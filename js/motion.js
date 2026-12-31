// Task 4 (core) — DeviceMotion/DeviceOrientation capture, gravity removal,
// sample rate, and gap detection. Recipe: ios-web-sensors →
// references/ios-sensor-recipes.md.
//
// Earth-frame rotation + GPS-course projection of a_long lands with Tasks 5–6;
// until then this exposes device-frame linear acceleration and the measured
// sample rate.

const TAU_G = 0.7;            // gravity low-pass time constant (s)
const G_STD = 9.80665;        // standard gravity, m/s² (renormalization target)
const STATIONARY_LIN = 0.35;  // m/s² — below this, believe the car is still and refresh gravity

let listening = false;
let gravity = null;           // device-frame estimate, initialized from the FIRST sample
let lastT = 0;
let lin = { x: 0, y: 0, z: 0 };
let lastEventT = 0;
let orient = null;            // latest {alpha, beta, gamma} or null
let sampleCb = null;          // per-sample hook for the run engine
let runActive = false;        // true while the engine is RUNNING (freeze gravity)
let nowFn = () => performance.now();   // time source (overridable for tests)
const eventTimes = [];        // rolling ~3 s window for the rate estimate
let rateHz = 0;

function onMotion(e) {
  const a = e.accelerationIncludingGravity;
  if (!a || a.x == null) return;  // null on devices without a usable stream
  const now = nowFn();
  const dt = lastT ? Math.min((now - lastT) / 1000, 0.1) : 1 / 60;
  lastT = now;
  lastEventT = now;

  eventTimes.push(now);
  while (eventTimes.length && eventTimes[0] < now - 3000) eventTimes.shift();

  if (!gravity) {
    // Initialize from the first sample — never guess the sign (mount-dependent).
    gravity = { x: a.x, y: a.y, z: a.z };
  } else if (!runActive || Math.hypot(lin.x, lin.y, lin.z) < STATIONARY_LIN) {
    // No run in progress: keep tracking device orientation — re-orienting the
    // phone re-calibrates gravity. (A residual-magnitude-only gate left the
    // estimate stuck at the old orientation: standing the phone on end made
    // |a| read √2·g ≈ 13.9 m/s² forever — caught in the field.)
    // During a run: only tiny stationary corrections; re-estimating gravity
    // under acceleration would drag the estimate toward the acceleration.
    const alpha = dt / TAU_G;
    gravity.x += alpha * (a.x - gravity.x);
    gravity.y += alpha * (a.y - gravity.y);
    gravity.z += alpha * (a.z - gravity.z);
    const m = Math.hypot(gravity.x, gravity.y, gravity.z);
    if (m > 1e-6) {                       // renormalize to standard gravity
      const s = G_STD / m;
      gravity.x *= s; gravity.y *= s; gravity.z *= s;
    }
  }
  lin = { x: a.x - gravity.x, y: a.y - gravity.y, z: a.z - gravity.z };
  // Per-sample hook for the run engine: (performance.now(), signed dominant
  // horizontal-axis accel). Registered once by the UI; no-op between runs.
  if (sampleCb) sampleCb(now, getForwardAccel());
}

function onOrient(e) {
  if (e.alpha != null) orient = { alpha: e.alpha, beta: e.beta, gamma: e.gamma };
}

export function start(rateCb) {
  if (listening) return;
  window.addEventListener('devicemotion', onMotion);
  window.addEventListener('deviceorientation', onOrient);
  listening = true;
  setInterval(() => {
    if (eventTimes.length > 1) {
      const span = (eventTimes[eventTimes.length - 1] - eventTimes[0]) / 1000;
      rateHz = span > 0 ? (eventTimes.length - 1) / span : 0;
    }
    if (rateCb) rateCb(rateHz);
  }, 500);
}

export function getSampleRateHz() { return rateHz; }
export function getLinearAccel() { return { x: lin.x, y: lin.y, z: lin.z }; }
export function getOrientation() { return orient; }

// Register a per-sample callback (t, aRaw). Single subscriber — the run engine.
export function onSample(cb) { sampleCb = cb; }

// The UI sets this while the run engine is RUNNING: gravity then freezes
// (re-estimating it under acceleration would eat the signal). While false,
// gravity keeps tracking device orientation so re-orienting the phone
// re-calibrates it.
export function setRunActive(b) { runActive = !!b; }

// Test hook: override the time source so unit tests can run the filter in
// virtual time (background-tab timer throttling makes real-time tests slow
// and flaky). Pass null to restore performance.now().
export function _setNow(fn) { nowFn = fn || (() => performance.now()); }

// Seconds since the last devicemotion event (Infinity before the first).
// The engine uses this for the >0.5 s gap → degraded rule (Req 9.2).
export function getGapSec() {
  return lastEventT ? (performance.now() - lastEventT) / 1000 : Infinity;
}

// Mount-axis heuristic until GPS-course projection lands (Tasks 5–6): the
// dominant horizontal device axis. UI labels this as a heuristic.
export function getForwardAccel() {
  return Math.abs(lin.y) >= Math.abs(lin.x) ? lin.y : lin.x;
}