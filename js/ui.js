// UI shell: tab-bar navigation, disclaimer gating (Req 12), and the sensor
// controls + live status readouts (Tasks 3–5 wiring). Live-run display,
// summary sheet, and history rendering land with Tasks 9–10.

import { checkSecureContext, ensureMotion, ensureLocation } from './permissions.js';
import * as motion from './motion.js';
import * as gps from './gps.js';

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

export function initUI() {
  document.querySelectorAll('#tabbar .tab').forEach(btn =>
    btn.addEventListener('click', () => showScreen(btn.dataset.screen)));

  // Disclaimer gate — everything behind the modal is blocked until it's
  // acknowledged (Req 12.2).
  if (!storeGet('accel.disclaimerAck')) {
    document.getElementById('disclaimer').hidden = false;
  }
  document.getElementById('ackDisclaimer').addEventListener('click', () => {
    storeSet('accel.disclaimerAck', '1');
    document.getElementById('disclaimer').hidden = true;
  });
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

  // ── Motion ────────────────────────────────────────────────────────────
  btnMotion.addEventListener('click', async () => {
    btnMotion.disabled = true;
    const r = await ensureMotion();   // gesture-gated on iOS — keep as first await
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

  // ── GPS ───────────────────────────────────────────────────────────────
  let gpsHooked = false;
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

    if (!gpsHooked) {
      gpsHooked = true;
      gps.onFix(fix => {
        setSensorStatus('gps', 'active', 'ok');
        document.getElementById('stGpsAcc').textContent = fix.accuracyM.toFixed(1) + ' m';
        const sp = document.getElementById('stGpsSpeed');
        if (fix.speedMs == null) {
          sp.textContent = 'unavailable (stationary?)';
          sp.className = 'v';
        } else {
          sp.textContent = fix.speedMs.toFixed(1) + ' m/s = ' +
            (fix.speedMs * 2.23694).toFixed(1) + ' mph';
          sp.className = 'v ok';
        }
      });
      gps.onError(e => {
        if (e.code === 1) {  // PERMISSION_DENIED
          setSensorStatus('gps', 'denied', 'bad');
          showHint(DENIED_GPS_HINT);
          btnGps.textContent = 'GPS denied';
        } else {
          setSensorStatus('gps', 'error ' + e.code, 'bad');
          showHint('GPS error: ' + e.message + ' — tap to retry.');
          btnGps.disabled = false;
        }
      });
    }
    gps.start();
    btnGps.textContent = 'GPS running…';
  });
}