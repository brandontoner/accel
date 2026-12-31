// UI shell: navigation, disclaimer gating (Req 12), sensor controls, and the
// run controller (arm → live display → target crossings → summary → save).
// Tasks 3–5 (sensors) and 9–10 (run UI) wiring.

import { checkSecureContext, ensureMotion, ensureLocation } from './permissions.js';
import * as motion from './motion.js';
import * as gps from './gps.js';
import { createEngine } from './runEngine.js';
import { saveRun } from './storage.js';

const MPH = 2.23694;

// iOS: localStorage access can throw SecurityError when "Block All Cookies" is on
// (and quota errors in some private-browsing modes). Never let storage failures
// break the UI — fall back to an in-memory store for the session.
const memoryStore = new Map();
function storeGet(key) {
  try { return localStorage.getItem(key); }
  catch { return memoryStore.get(key) ?? null; }
}
function storeSet(key, value) {
  memoryStore.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* session-only */ }
}

const DENIED_MOTION_HINT =
  'Motion access was denied. On iPhone: allow motion for this site in Settings → ' +
  'Safari (Motion & Orientation Access), or reload and accept the prompt.';
const DENIED_GPS_HINT =
  'Location access was denied. On iPhone: Settings → Privacy & Security → Location ' +
  'Services (plus per-site access for Safari), then reload.';

const TARGET_LABELS = {
  t60: '0–60 mph', t100: '0–100 mph', ft1000: '1000 ft',
  quarterMi: '¼ mile', mph60to100: '60–100 mph',
};

// ── audio feedback (WebAudio; iOS needs a gesture to start the context) ──────
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
    catch { audioCtx = null; }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
function beep(freq = 880, ms = 90) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.22, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + ms / 1000);
  o.connect(g); g.connect(ctx.destination);
  o.start(); o.stop(ctx.currentTime + ms / 1000);
}

// ── toast + flash ────────────────────────────────────────────────────────────
let toastTimer = 0;
function toast(msg, ms = 3500) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
function flash() {
  const el = document.getElementById('flash');
  if (!el) return;
  el.classList.remove('on');
  void el.offsetWidth;            // restart the CSS animation
  el.classList.add('on');
}

// ── screen wake lock (Safari 16.4+). Held while a run is active OR the user's
// "keep screen on" toggle is on. The browser auto-releases the lock when the
// page is hidden (or on low battery); the visibilitychange + release handlers
// re-acquire it, so reporting keeps flowing instead of pausing with the screen.
let screenLock = null;
let screenOnWanted = false;   // user toggle (persisted)
let runWantsLock = false;     // true while a run is active
const wakeLockSupported = ('wakeLock' in navigator);

function screenLockShouldHold() { return screenOnWanted || runWantsLock; }

async function syncScreenLock() {
  if (!wakeLockSupported) return;
  if (screenLockShouldHold() && !screenLock) {
    try {
      screenLock = await navigator.wakeLock.request('screen');
      screenLock.addEventListener('release', () => { screenLock = null; });
    } catch { screenLock = null; }
  } else if (!screenLockShouldHold() && screenLock) {
    try { await screenLock.release(); } catch { /* already released */ }
    screenLock = null;
  }
}

function bindScreenToggle() {
  const t = document.getElementById('screenOnToggle');
  if (!t) return;
  if (!wakeLockSupported) {
    t.disabled = true;
    const hint = document.getElementById('screenOnHint');
    if (hint) {
      hint.textContent = 'This browser doesn\'t support the Screen Wake Lock API (needs iOS 16.4+). ' +
        'Instead use Settings → Display & Brightness → Auto-Lock → Never.';
      hint.hidden = false;
    }
    return;
  }
  screenOnWanted = storeGet('accel.screenOn') === '1';
  t.checked = screenOnWanted;
  t.addEventListener('change', () => {
    screenOnWanted = t.checked;
    storeSet('accel.screenOn', screenOnWanted ? '1' : '0');
    syncScreenLock();
  });
  // Best-effort acquire on load if it was left on; iOS may require a gesture,
  // so retry on the first tap if the initial request didn't stick.
  syncScreenLock();
  if (screenOnWanted && !screenLock) {
    const retry = () => { syncScreenLock(); document.removeEventListener('pointerdown', retry); };
    document.addEventListener('pointerdown', retry);
  }
}

// ── shell ────────────────────────────────────────────────────────────────────
export function initUI() {
  document.querySelectorAll('#tabbar .tab').forEach(btn =>
    btn.addEventListener('click', () => showScreen(btn.dataset.screen)));

  // Disclaimer gate — everything behind the modal is blocked until acknowledged.
  if (!storeGet('accel.disclaimerAck')) {
    document.getElementById('disclaimer').hidden = false;
  }
  document.getElementById('ackDisclaimer').addEventListener('click', () => {
    storeSet('accel.disclaimerAck', '1');
    document.getElementById('disclaimer').hidden = true;
  });

  bindScreenToggle();
}

export function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
  document.querySelectorAll('#tabbar .tab').forEach(t =>
    t.classList.toggle('active', t.dataset.screen === id));
}

export function setSensorStatus(which, text, cls = '') {
  const el = document.getElementById(which === 'motion' ? 'stMotion' : 'stGps');
  if (!el) return;
  el.textContent = text;
  el.className = 'v ' + cls;
}

function showHint(text) {
  const el = document.getElementById('sensorHint');
  el.textContent = text;
  el.hidden = false;
}

// Live |a| readout + stall warning (Req 9.2 visibility).
let accelTimer = 0;
function startAccelTicker() {
  if (accelTimer) return;
  accelTimer = setInterval(() => {
    const el = document.getElementById('stAccel');
    if (!el) return;
    const gap = motion.getGapSec();
    if (gap > 0.5) {
      el.textContent = 'stalled — gap ' + gap.toFixed(1) + ' s';
      el.className = 'v warn';
      return;
    }
    const a = motion.getLinearAccel();
    el.textContent = Math.hypot(a.x, a.y, a.z).toFixed(2) + ' m/s²';
    el.className = 'v';
  }, 250);
}

// ── sensor controls (manual enable buttons) ──────────────────────────────────
export function bindSensorControls() {
  const btnMotion = document.getElementById('btnMotion');
  const btnGps = document.getElementById('btnGps');
  if (!btnMotion || !btnGps) return;

  if (!checkSecureContext()) {
    btnMotion.disabled = true;
    btnGps.disabled = true;
    showHint('Sensors need a secure context (HTTPS). See the banner above.');
    return;
  }

  btnMotion.addEventListener('click', async () => {
    btnMotion.disabled = true;
    const r = await ensureMotion();
    if (r === 'granted') {
      setSensorStatus('motion', 'listening', 'ok');
      const t0 = performance.now();
      motion.start(rate => {
        const el = document.getElementById('stMotionRate');
        if (!el) return;
        if (rate > 0) { el.textContent = rate.toFixed(1) + ' Hz'; el.className = 'v ok'; }
        else if (performance.now() - t0 > 2500) {
          el.textContent = 'no events — no motion sensor?'; el.className = 'v warn';
        } else { el.textContent = 'waiting…'; el.className = 'v'; }
      });
      startAccelTicker();
      btnMotion.textContent = 'Motion running…';
    } else if (r === 'denied') {
      setSensorStatus('motion', 'denied', 'bad');
      showHint(DENIED_MOTION_HINT);
      btnMotion.textContent = 'Motion denied';
    } else if (r === 'unsupported') {
      setSensorStatus('motion', 'unsupported', 'warn');
      btnMotion.textContent = 'No motion API';
    } else {
      setSensorStatus('motion', r, 'bad');
      showHint('Motion permission error (' + r + '). Tap to retry.');
      btnMotion.disabled = false;
    }
  });

  btnGps.addEventListener('click', async () => {
    btnGps.disabled = true;
    const perm = await ensureLocation();
    if (perm === 'denied') {
      setSensorStatus('gps', 'denied', 'bad');
      showHint(DENIED_GPS_HINT);
      btnGps.textContent = 'GPS denied';
      return;
    }
    if (perm === 'unsupported') {
      setSensorStatus('gps', 'unsupported', 'warn');
      btnGps.textContent = 'No GPS API';
      return;
    }
    setSensorStatus('gps', perm === 'granted' ? 'starting…' : 'waiting for permission…', 'warn');
    if (!gpsReadoutHooked) {
      gpsReadoutHooked = true;
      gps.onFix(fix => {
        setSensorStatus('gps', 'active', 'ok');
        const acc = document.getElementById('stGpsAcc');
        if (acc) acc.textContent = fix.accuracyM.toFixed(1) + ' m';
        const sp = document.getElementById('stGpsSpeed');
        if (sp) {
          if (fix.speedMs == null) { sp.textContent = 'unavailable (stationary?)'; sp.className = 'v'; }
          else {
            sp.textContent = fix.speedMs.toFixed(1) + ' m/s = ' + (fix.speedMs * MPH).toFixed(1) + ' mph';
            sp.className = 'v ok';
          }
        }
      });
    }
    gps.start();
    setSensorStatus('gps', 'active', 'ok');
    btnGps.textContent = 'GPS running…';
  });
}

let gpsReadoutHooked = false;

// ── run controller ───────────────────────────────────────────────────────────
let engine = null;
let liveTimer = 0;
let t0At = null;                 // performance-frame ms of launch
let firedTargets = {};           // key -> seconds since t0

export function bindRunControls() {
  document.getElementById('modeStanding').addEventListener('click', () => onModeClick('standing'));
  document.getElementById('modeRolling').addEventListener('click', () => onModeClick('rolling'));
  document.getElementById('btnEnd').addEventListener('click', () => { if (engine) engine.endRun(); });
  document.getElementById('btnManual').addEventListener('click', () => {
    if (engine && engine.manualT0(performance.now())) beep(1000, 120);
  });
  document.getElementById('btnNewRun').addEventListener('click', resetRunUI);

  // Sensor → engine feeds, registered once (no-op between runs when engine=null).
  motion.onSample((t, aRaw) => { if (engine) engine.feedMotion(t, aRaw); });
  gps.onFix(fix => {
    if (engine) engine.feedGps({
      t: performance.now(), speedMs: fix.speedMs, accuracyM: fix.accuracyM,
      lat: fix.lat, lon: fix.lon,
    });
  });

  // Re-acquire the wake lock when returning to the page (run or toggle wants it).
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') syncScreenLock();
  });
}

async function onModeClick(mode) {
  if (engine) {
    const s = engine.state();
    if (s !== 'IDLE' && s !== 'COMPLETE') { toast('A run is already in progress.'); return; }
  }
  ensureAudio();                 // unlock audio inside the gesture
  // One-tap arm: ensure sensors (gesture-gated permissions), then start the run.
  const m = await ensureMotion();
  if (m !== 'granted') {
    setSensorStatus('motion', m === 'denied' ? 'denied' : m, 'bad');
    toast(m === 'denied' ? 'Motion permission is required to measure.' : 'Motion unavailable (' + m + ').');
    return;
  }
  motion.start(() => {});        // idempotent; the sensor card shows the rate if present
  startAccelTicker();
  setSensorStatus('motion', 'listening', 'ok');

  const g = await ensureLocation();
  if (g === 'denied') {
    setSensorStatus('gps', 'denied', 'bad');
    toast('Location permission is required to measure.');
    return;
  }
  gps.start();
  setSensorStatus('gps', g === 'granted' ? 'active' : 'waiting for GPS…', 'ok');

  startRun(mode);
}

function startRun(mode) {
  engine = createEngine({});
  t0At = null;
  firedTargets = {};

  engine.on('state', s => { renderRunState(s); motion.setRunActive(s === 'RUNNING'); });
  engine.on('t0', d => { t0At = d.at; beep(1040, 130); flash(); renderRunState('RUNNING'); });
  engine.on('target', d => {
    if (t0At != null) firedTargets[d.key] = (d.t - t0At) / 1000;
    beep(880, 90); flash();
    renderTargets();
  });
  engine.on('complete', run => {
    beep(660, 220);
    saveRun(run);
    showSummary(run);
    runWantsLock = false; syncScreenLock();
    stopLive();
  });
  engine.on('invalid', d => {
    toast('Run invalidated: ' + d.reason);
    stopLive();
    resetRunUI();
  });
  engine.on('degraded', r => toast('Run degraded: ' + r));

  engine.arm(mode);
  document.getElementById('modeStanding').disabled = true;
  document.getElementById('modeRolling').disabled = true;
  document.getElementById('runPanel').hidden = false;
  document.getElementById('summaryCard').hidden = true;
  runWantsLock = true; syncScreenLock();
  startLive();
  renderRunState(engine.state());
  renderTargets();
}

function startLive() {
  stopLive();
  liveTimer = setInterval(() => {
    if (!engine) return;
    document.getElementById('liveSpeed').textContent = (engine.getSpeed() * MPH).toFixed(0);
    document.getElementById('liveElapsed').textContent =
      (t0At != null ? (performance.now() - t0At) / 1000 : 0).toFixed(2) + ' s';
    const d = engine.getDistance(performance.now());
    document.getElementById('liveDist').textContent =
      d < 1000 ? d.toFixed(0) + ' m' : (d / 1000).toFixed(2) + ' km';
    renderNextTarget();
  }, 100);
}
function stopLive() { clearInterval(liveTimer); liveTimer = 0; }

function renderRunState(s) {
  const el = document.getElementById('runState');
  if (!el) return;
  const standing = !engine || engine.mode() === 'standing';
  const map = {
    ARMING: 'ARMING — waiting for a GPS fix…',
    ARMED: standing ? 'ARMED — launch when ready' : 'ARMED — waiting to cross 60 mph',
    RUNNING: 'RUNNING',
    COMPLETE: 'COMPLETE',
    INVALID: 'INVALID',
  };
  el.textContent = map[s] || s;
  el.className = 'run-state state-' + String(s).toLowerCase();
}

function renderNextTarget() {
  const el = document.getElementById('liveTarget');
  if (!el || !engine) return;
  const next = engine.getTargets().find(tg => firedTargets[tg.key] == null);
  if (!next) { el.textContent = 'all targets crossed'; return; }
  if (next.type === 'speed') {
    const gapMph = (next.threshold - engine.getSpeed()) * MPH;
    el.textContent = next.label + (gapMph > 0 ? ' · ' + gapMph.toFixed(0) + ' mph to go' : '');
  } else {
    const gap = next.threshold - engine.getDistance(performance.now());
    el.textContent = next.label + (gap > 0 ? ' · ' + gap.toFixed(0) + ' m to go' : '');
  }
}

function renderTargets() {
  const el = document.getElementById('targetList');
  if (!el || !engine) return;
  el.innerHTML = engine.getTargets().map(tg => {
    const t = firedTargets[tg.key];
    return '<div class="target-row' + (t != null ? ' hit' : '') + '">' +
      '<span>' + tg.label + '</span><span>' + (t != null ? t.toFixed(2) + ' s' : '–') + '</span></div>';
  }).join('');
}

function showSummary(run) {
  const card = document.getElementById('summaryCard');
  const body = document.getElementById('summaryBody');
  if (!card || !body) return;
  const m = run.metrics || {};
  const fmt = v => (v != null ? v.toFixed(2) + ' s' : '—');
  const rows = [];
  if (m.mph0to60 != null) rows.push(['0–60 mph', fmt(m.mph0to60)]);
  if (m.mph0to100 != null) rows.push(['0–100 mph', fmt(m.mph0to100)]);
  if (m.ft1000 != null) rows.push(['1000 ft', fmt(m.ft1000)]);
  if (m.quarterMi != null) rows.push(['¼ mile', fmt(m.quarterMi)]);
  if (m.mph60to100 != null) rows.push(['60–100 mph', fmt(m.mph60to100)]);
  let html = rows.map(([k, v]) =>
    '<div class="row"><span class="k">' + k + '</span><span class="v">' + v + '</span></div>').join('');
  if (run.quality && run.quality.degraded) html += '<div class="hint warn-text">⚠ Degraded run — check quality flags in History.</div>';
  if (run.distanceEstimated) html += '<div class="hint">Distance partly estimated (GPS gap during run).</div>';
  body.innerHTML = html;
  card.hidden = false;
  document.getElementById('runPanel').hidden = true;
}

function resetRunUI() {
  engine = null;
  motion.setRunActive(false);
  runWantsLock = false; syncScreenLock();
  t0At = null;
  firedTargets = {};
  stopLive();
  const rp = document.getElementById('runPanel');
  const sc = document.getElementById('summaryCard');
  if (rp) rp.hidden = true;
  if (sc) sc.hidden = true;
  const ms = document.getElementById('modeStanding');
  const mr = document.getElementById('modeRolling');
  if (ms) ms.disabled = false;
  if (mr) mr.disabled = false;
}