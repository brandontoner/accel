// Task 6 — speed fusion: complementary filter (GPS anchor + accelerometer
// interpolation). Recipe: ios-web-sensors → references/ios-sensor-recipes.md.
//
//   per motion sample (dt ≈ 10-16 ms):  v̂ ← v̂ + a_long · dt
//   per valid GPS fix (~1 Hz):          v̂ ← v̂ + k · (v_gps − v̂),  k ≈ 0.15-0.3
//
// a_long (forward/longitudinal acceleration along the direction of travel) is
// supplied by the caller. Deriving it from a raw device-axis reading requires the
// axis SIGN resolved against the travel direction (mount-dependent); see
// deriveForwardAccel below — it self-calibrates the sign against the GPS speed
// derivative, so no attitude/magnetometer math is needed.

export function createFusion(opts = {}) {
  const k = opts.fusionK != null ? opts.fusionK : 0.5;
  const SPIKE_MS = 12;          // m/s jump between closely-spaced fixes = multipath
  const SPIKE_GAP_MS = 2000;    // only spike-check fixes closer together than this
  let v = 0;                 // fused speed, m/s
  let lastMotionT = null;
  let lastGpsV = null;       // last ACCEPTED GPS speed (spike reference)
  let lastGpsT = null;
  let gpsSuspect = false;

  return {
    // Integrate forward acceleration between GPS fixes.
    updateMotion(t, aLong) {
      if (lastMotionT != null) {
        const dt = Math.min(Math.max((t - lastMotionT) / 1000, 0), 0.1);
        v = Math.max(0, v + aLong * dt);
      }
      lastMotionT = t;
    },
    // Anchor toward a GPS Doppler speed. The sanity check is FIX-TO-FIX, not
    // fix-to-v̂: a closely-spaced fix jumping >SPIKE_MS from the last accepted
    // GPS speed is multipath and is rejected. (Comparing to v̂ instead false-
    // freezes during normal convergence lag — v̂ legitimately trails GPS while
    // the axis sign locks and between fixes — a bug caught by unit test.)
    updateGpsFix(t, vMs) {
      if (vMs == null || Number.isNaN(vMs)) return;
      const gap = lastGpsT != null ? t - lastGpsT : Infinity;
      if (lastGpsV != null && gap < SPIKE_GAP_MS && Math.abs(vMs - lastGpsV) > SPIKE_MS) {
        gpsSuspect = true;
        return;                 // reject: no anchor, reference unchanged
      }
      gpsSuspect = false;
      lastGpsV = vMs;
      lastGpsT = t;
      v += k * (vMs - v);
    },
    speed() { return v; },
    isGpsSuspect() { return gpsSuspect; },
    reset() { v = 0; lastMotionT = null; lastGpsV = null; lastGpsT = null; gpsSuspect = false; },
  };
}

// Resolve the forward-axis SIGN of a raw (device-frame, dominant-horizontal-axis)
// acceleration reading against the travel direction, using the GPS speed
// derivative. Mount orientation is unknown, so the device axis may point
// forward (+) or backward (−); the GPS derivative tells us which during any
// real acceleration/deceleration.
//
//   aRaw      signed accel on the dominant horizontal device axis (m/s²)
//   gpsDeriv  d(speed)/dt from recent GPS fixes (m/s²); 0 if not yet known
//   axisSign  previously resolved sign (±1) or 0 if undetermined
//
// Returns {aLong, axisSign}. aLong is null until the sign can be determined.
export function deriveForwardAccel(aRaw, gpsDeriv, axisSign, opts = {}) {
  const aMin = opts.aMin != null ? opts.aMin : 0.3;   // accel signal floor (m/s²)
  const dMin = opts.dMin != null ? opts.dMin : 0.3;   // GPS-derivative floor (m/s²)
  let sign = axisSign || 0;
  if (Math.abs(gpsDeriv) >= dMin && Math.abs(aRaw) >= aMin) {
    // Lock the sign so that forward accel agrees with the GPS speed trend:
    // sign(aLong) must equal sign(gpsDeriv) during acceleration.
    sign = Math.sign(gpsDeriv * aRaw) || 1;
  }
  if (sign === 0) return { aLong: null, axisSign: 0 };
  return { aLong: sign * aRaw, axisSign: sign };
}