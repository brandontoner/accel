// Task 8 — pure functions: distance accumulation, crossing interpolation,
// metric computation, unit conversion. No DOM, no platform APIs — fully
// unit-testable (design.md → Components and Interfaces → metrics.js).

export const MPH_TO_MS = 0.44704;
export const M_TO_FT = 3.28084;
export const FT_TO_M = 0.3048;

export function haversineM(lat1, lon1, lat2, lon2) {
  const R = 6371000, toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad, dLon = (lon2 - lon1) * toRad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Time at which an ascending `val` series crosses `threshold`, linearly
// interpolated between the bracketing samples. samples: [{t, val}] ascending.
// Returns interpolated t, or null if the threshold was never crossed.
export function crossingTime(samples, threshold) {
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1], b = samples[i];
    if (a.val < threshold && b.val >= threshold) {
      const frac = (threshold - a.val) / (b.val - a.val);
      return a.t + frac * (b.t - a.t);
    }
  }
  return null;
}

// Distance accumulator: GPS haversine between fixes is the ground truth;
// between fixes the estimate dead-reckons from the last fix (sBase + v·dt)
// WITHOUT double-counting. A zero-point offset (set at launch via markZero)
// makes estimate() return distance SINCE that point, so the launch→first-fix
// segment is counted instead of dropped (and pre-launch distance excluded).
export function createDistanceTracker() {
  let sBase = 0;          // GPS-accumulated meters at lastFixT
  let lastFix = null;     // {lat, lon}
  let lastFixT = null;
  let offset = 0;         // distance (in the same frame) treated as zero
  return {
    addFix(t, lat, lon) {
      if (lat != null && lon != null) {
        if (lastFix) sBase += haversineM(lastFix.lat, lastFix.lon, lat, lon);
        lastFix = { lat, lon };
      }
      lastFixT = t;
      return sBase;
    },
    // Estimated distance at time t (between fixes): base + dead reckoning − offset.
    estimate(t, vMs) {
      const dr = lastFixT == null ? 0 : Math.max(0, vMs || 0) * Math.min(Math.max((t - lastFixT) / 1000, 0), 2);
      return sBase + dr - offset;
    },
    // Treat the current estimated distance as zero (called at launch t0).
    markZero(t, vMs) {
      offset = this.estimate(t, vMs);
    },
    get base() { return sBase; },
    reset() { sBase = 0; lastFix = null; lastFixT = null; offset = 0; },
  };
}

// Derive the five metric times (seconds) from a run's t0 and crossing events.
// mode: 'standing' | 'rolling'. events: {t60?, t100?, ft1000?, quarterMi?}
// (monotonic ms). Returns a metrics object with only the applicable keys.
export function computeMetrics(mode, t0At, events) {
  const m = {};
  const dt = (key) => (events[key] != null ? (events[key] - t0At) / 1000 : undefined);
  if (mode === 'standing') {
    const a = dt('t60'); if (a !== undefined) m.mph0to60 = a;
    const b = dt('t100'); if (b !== undefined) m.mph0to100 = b;
    const c = dt('ft1000'); if (c !== undefined) m.ft1000 = c;
    const d = dt('quarterMi'); if (d !== undefined) m.quarterMi = d;
  } else {
    const e = dt('t100'); if (e !== undefined) m.mph60to100 = e;
  }
  // Strip undefined so JSON stays clean.
  for (const k of Object.keys(m)) if (m[k] === undefined) delete m[k];
  return m;
}