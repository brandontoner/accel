// Task 5 (core) — watchPosition with high accuracy and zero caching, emitting
// EVERY fix iOS delivers without additional throttling (Req 10.4), plus course
// exposure. Accuracy gating (>50 m excluded from fusion) and the speed-vs-
// position-delta sanity check are consumed by fusion (Task 6); this module
// emits everything with quality fields attached.

const fixListeners = [];
const errListeners = [];
let watching = false;
let lastFix = null;

function onPos(p) {
  const c = p.coords;
  lastFix = {
    t: p.timestamp,
    lat: c.latitude,
    lon: c.longitude,
    speedMs: c.speed,        // null while stationary (iOS)
    accuracyM: c.accuracy,
    headingDeg: c.heading,   // null while stationary (iOS)
    altM: c.altitude,
  };
  for (const cb of fixListeners) cb(lastFix);
}

function onErr(e) {
  for (const cb of errListeners) cb(e);
}

export function start() {
  if (watching || !('geolocation' in navigator)) return;
  watching = true;
  navigator.geolocation.watchPosition(onPos, onErr,
    { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}

export function onFix(cb) { fixListeners.push(cb); }
export function onError(cb) { errListeners.push(cb); }

export function getCourse() {
  return lastFix && lastFix.headingDeg != null
    ? { headingDeg: lastFix.headingDeg, speedMs: lastFix.speedMs }
    : null;
}

export function getLastFix() { return lastFix; }