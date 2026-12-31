// Task 7 — run state machine (design.md → Run engine and targets):
//   IDLE → ARMING → ARMED → RUNNING → COMPLETE / INVALID
//
// The engine consumes RAW sensor feeds (feedMotion / feedGps) and owns fusion +
// distance tracking internally, so it is fully testable with synthetic data;
// the UI layer only wires motion.js/gps.js callbacks to these feeds and renders
// events. Time base: monotonic ms (the `t` carried by each feed). Wall-clock
// timestamps for the saved run record come from Date.now().

import { createFusion, deriveForwardAccel } from './fusion.js';
import { createDistanceTracker, computeMetrics, MPH_TO_MS } from './metrics.js';

const STANDING_TARGETS = [
  { key: 't60',       type: 'speed', threshold: 60 * MPH_TO_MS,  label: '0–60 mph' },
  { key: 't100',      type: 'speed', threshold: 100 * MPH_TO_MS, label: '0–100 mph' },
  { key: 'ft1000',    type: 'dist',  threshold: 304.8,           label: '1000 ft' },
  { key: 'quarterMi', type: 'dist',  threshold: 402.336,         label: '¼ mile' },
];
const ROLLING_TARGETS = [
  { key: 't100', type: 'speed', threshold: 100 * MPH_TO_MS, label: '60–100 mph' },
];

export function createEngine(opts = {}) {
  const settings = Object.assign({
    launchSpeedMs: 1.0 * MPH_TO_MS,   // 1.0 mph launch threshold (Req 3.2)
    launchAccel: 0.5,                 // m/s² sustain threshold
    launchAccelSustainMs: 300,
    fusionK: 0.5,
    armFixAccuracyM: 30,              // Req 3.1 arming gate
    motionGapMs: 500,                 // Req 9.2 degraded threshold
    gpsBadAccuracyM: 50,              // Req 9.3 degraded threshold
    rollingStartMs: 60 * MPH_TO_MS,
    rollingManualMinMs: 58 * MPH_TO_MS,  // Req 6.4
    // Must span ≥2 GPS fixes at ~1 Hz, or the derivative never sees two points
    // and the forward-axis sign never locks (a 1000 ms window trims the older
    // fix just before each new arrival — caught by unit test). 3000 ms holds 2-3.
    gpsHistWindowMs: 3000,
  }, opts.settings);

  const fusion = opts.fusion || createFusion({ fusionK: settings.fusionK });
  const dist = createDistanceTracker();

  let state = 'IDLE';
  let mode = null;
  let t0 = null;                    // {at, source, speedMs}
  let events = {};                  // key -> interpolated crossing time (ms)
  let degraded = false;
  let distanceEstimated = false;
  let invalidReason = null;
  let wallStart = null;

  // detection state
  let accelSustainStart = null;
  let prevV = 0, prevT = null;      // previous motion sample (speed bracket)
  let prevS = 0;                    // previous distance estimate
  let rollingNeedDown = false;      // rolling hysteresis (Req 6.3)
  let axisSign = 0;
  let gpsHist = [];                 // [{t, v}] recent GPS speeds for derivative
  let lastMotionT = null;
  let lastGpsT = null;
  let fixCount = 0, accSum = 0;

  const listeners = { t0: [], target: [], complete: [], invalid: [], state: [], degraded: [] };
  const emit = (ev, data) => (listeners[ev] || []).forEach(cb => { try { cb(data); } catch (e) { console.error(e); } });
  const setState = (s) => { state = s; emit('state', s); };
  const markDegraded = (reason) => { if (!degraded) { degraded = true; emit('degraded', reason); } };

  const targets = () => (mode === 'rolling' ? ROLLING_TARGETS : STANDING_TARGETS);

  // d(speed)/dt over the recent GPS window (m/s²); 0 if not yet knowable.
  function gpsDerivative(t) {
    while (gpsHist.length && t - gpsHist[0].t > settings.gpsHistWindowMs) gpsHist.shift();
    if (gpsHist.length < 2) return 0;
    const a = gpsHist[0], b = gpsHist[gpsHist.length - 1];
    const dt = (b.t - a.t) / 1000;
    return dt > 0.15 ? (b.v - a.v) / dt : 0;
  }

  function recordT0(at, source, speedMs) {
    t0 = { at, source, speedMs };
    wallStart = Date.now();
    dist.markZero(at, fusion.speed());   // distance counts from launch (Req 5.1)
    prevS = 0;
    setState('RUNNING');
    emit('t0', { at, source, speedMs });
  }

  function checkSpeedTargets(t, v) {
    if (prevT == null) return;
    for (const tg of targets()) {
      if (tg.type !== 'speed' || events[tg.key] != null) continue;
      if (prevV < tg.threshold && v >= tg.threshold) {
        const frac = (tg.threshold - prevV) / (v - prevV);
        const tc = prevT + frac * (t - prevT);
        events[tg.key] = tc;
        emit('target', { key: tg.key, label: tg.label, t: tc, value: tg.threshold });
      }
    }
  }

  function checkDistTargets(t, s) {
    if (prevT == null) return;
    for (const tg of targets()) {
      if (tg.type !== 'dist' || events[tg.key] != null) continue;
      if (prevS < tg.threshold && s >= tg.threshold) {
        const frac = (tg.threshold - prevS) / (s - prevS);
        const tc = prevT + frac * (t - prevT);
        events[tg.key] = tc;
        emit('target', { key: tg.key, label: tg.label, t: tc, value: tg.threshold });
      }
    }
  }

  function allTargetsDone() {
    return targets().every(tg => events[tg.key] != null);
  }

  function finish(complete) {
    if (state !== 'RUNNING') return;
    setState(complete ? 'COMPLETE' : 'COMPLETE');
    const run = buildRun();
    emit('complete', run);
  }

  function buildRun() {
    const metrics = computeMetrics(mode, t0 ? t0.at : 0, events);
    return {
      id: 'run-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      startedAt: new Date(wallStart || Date.now()).toISOString(),
      mode,
      t0: t0 ? { at: t0.at, source: t0.source, speedMs: t0.speedMs } : null,
      events: { ...events },
      metrics,
      distanceEstimated,
      quality: {
        gpsFixes: fixCount,
        avgAccuracyM: fixCount ? +(accSum / fixCount).toFixed(1) : null,
        motionHz: null,             // filled by UI from motion.getSampleRateHz()
        degraded,
      },
    };
  }

  return {
    state: () => state,
    mode: () => mode,
    getSpeed: () => fusion.speed(),
    getDistance: (t) => dist.estimate(t, fusion.speed()),
    getTargets: () => targets().map(tg => ({ key: tg.key, type: tg.type, threshold: tg.threshold, label: tg.label })),
    isDegraded: () => degraded,

    on(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); },

    arm(m) {
      if (state !== 'IDLE') return false;
      mode = m;
      fusion.reset();
      dist.reset();
      t0 = null; events = {}; degraded = false; distanceEstimated = false;
      invalidReason = null;
      accelSustainStart = null;
      prevV = 0; prevT = null; prevS = 0;
      axisSign = 0; gpsHist = [];
      lastMotionT = null; lastGpsT = null;
      fixCount = 0; accSum = 0;
      rollingNeedDown = false;
      setState('ARMING');
      return true;
    },

    // Feed one motion sample. aRaw = signed dominant-horizontal-axis accel.
    feedMotion(t, aRaw) {
      if (lastMotionT != null && t - lastMotionT > settings.motionGapMs) {
        markDegraded('motion gap ' + Math.round(t - lastMotionT) + ' ms');
      }
      lastMotionT = t;

      const { aLong, axisSign: ns } = deriveForwardAccel(aRaw, gpsDerivative(t), axisSign);
      if (ns) axisSign = ns;
      fusion.updateMotion(t, aLong != null ? aLong : 0);
      const v = fusion.speed();

      if (state === 'ARMED') {
        if (mode === 'standing') {
          // Launch = onset of sustained acceleration (Req 3.2, refined by unit
          // testing): a fused-speed crossing is unreliable this early because the
          // forward-axis sign needs ~2 GPS fixes to lock, so v̂ lags badly during
          // the first second. t0 is timestamped at the accel onset — the true
          // launch instant — once the sustain window confirms it.
          if (aRaw != null && Math.abs(aRaw) >= settings.launchAccel) {
            if (accelSustainStart == null) accelSustainStart = t;
            if ((t - accelSustainStart) >= settings.launchAccelSustainMs) {
              recordT0(accelSustainStart, 'auto', 0);
            }
          } else {
            accelSustainStart = null;
          }
        } else {
          // Rolling: t0 = upward 60 mph crossing, with down-crossing hysteresis.
          if (prevT != null) {
            if (rollingNeedDown) {
              if (prevV >= settings.rollingStartMs && v < settings.rollingStartMs) rollingNeedDown = false;
            } else if (prevV < settings.rollingStartMs && v >= settings.rollingStartMs) {
              const frac = (settings.rollingStartMs - prevV) / (v - prevV);
              recordT0(prevT + frac * (t - prevT), 'auto', settings.rollingStartMs);
            }
          }
        }
      }

      if (state === 'RUNNING') {
        checkSpeedTargets(t, v);
        const s = dist.estimate(t, v);
        checkDistTargets(t, s);
        prevS = s;
        if (allTargetsDone()) finish(true);
      }

      prevV = v; prevT = t;
    },

    // Feed one GPS fix: {t, speedMs, accuracyM, lat?, lon?}.
    feedGps(fix) {
      fixCount++;
      accSum += fix.accuracyM || 0;
      if (fix.accuracyM != null && fix.accuracyM > settings.gpsBadAccuracyM) {
        markDegraded('GPS accuracy ' + Math.round(fix.accuracyM) + ' m');
      }
      if (fix.speedMs != null && !Number.isNaN(fix.speedMs)) {
        gpsHist.push({ t: fix.t, v: fix.speedMs });
        fusion.updateGpsFix(fix.t, fix.speedMs);
      }
      if (fix.lat != null && fix.lon != null) {
        dist.addFix(fix.t, fix.lat, fix.lon);
      } else if (state === 'RUNNING') {
        distanceEstimated = true;   // Req 5.4: distance without positional fixes
      }
      lastGpsT = fix.t;

      if (state === 'ARMING') {
        // Arming gate: a fix accurate enough to trust (Req 3.1).
        if (fix.accuracyM != null && fix.accuracyM <= settings.armFixAccuracyM) {
          setState('ARMED');
          if (mode === 'rolling' && fusion.speed() >= settings.rollingStartMs) {
            rollingNeedDown = true;   // already above 60 — wait for a fresh crossing
          }
        }
      }
    },

    // Manual t0 override (Req 3.4 standing / Req 6.4 rolling).
    manualT0(t) {
      if (state !== 'ARMED') return false;
      const v = fusion.speed();
      if (mode === 'rolling' && v < settings.rollingManualMinMs) return false;
      recordT0(t, 'manual', v);
      return true;
    },

    endRun() { if (state === 'RUNNING') finish(false); },

    invalidate(reason) {
      if (state === 'COMPLETE' || state === 'INVALID') return;
      invalidReason = reason || 'invalidated';
      setState('INVALID');
      emit('invalid', { reason: invalidReason });
    },
  };
}