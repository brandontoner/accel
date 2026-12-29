// Task 5 — watchPosition (high accuracy, no caching), fix filtering, course
// exposure (design.md → Sensor pipeline → GPS).

export function start() {
  // TODO(Task 5): navigator.geolocation.watchPosition with
  // {enableHighAccuracy: true, maximumAge: 0}; emit EVERY fix iOS delivers
  // without additional throttling (Req 10.4).
  throw new Error('gps.start: not implemented (Task 5)');
}

export function onFix(cb) {
  // TODO(Task 5): cb({t, lat, lon, speedMs|null, accuracyM, headingDeg|null, altM})
  // Accuracy gating: >50 m excluded from fusion but counted for quality stats
  // (Req 9.3); coords.speed vs position-delta sanity check (>3 m/s mismatch
  // flags the fix suspect).
  throw new Error('gps.onFix: not implemented (Task 5)');
}

export function getCourse() {
  // TODO(Task 5): {headingDeg, speedMs} | null — null while stationary/parked.
  return null;
}