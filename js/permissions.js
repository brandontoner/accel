// Task 3 — permission flows per design.md → Error Handling and the
// ios-web-sensors recipe. ensureMotion MUST be called directly from a user
// gesture on iOS (Req 1.1): DeviceMotionEvent.requestPermission() rejects
// outside a gesture handler.

export function checkSecureContext() {
  return window.isSecureContext;
}

// Returns 'granted' | 'denied' | 'unsupported' | 'error:<name>'
export async function ensureMotion() {
  if (typeof DeviceMotionEvent === 'undefined') return 'unsupported';
  if (typeof DeviceMotionEvent.requestPermission === 'function') {
    // iOS 13+: gesture-gated. The call below must stay the first await in the
    // click handler that invokes this.
    let r;
    try {
      r = await DeviceMotionEvent.requestPermission();
    } catch (e) {
      return 'error:' + ((e && e.name) || e);
    }
    if (r !== 'granted') return 'denied';
    // Orientation is a companion stream (attitude for later earth-frame math);
    // its denial must never block motion.
    if (typeof DeviceOrientationEvent !== 'undefined' &&
        typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { await DeviceOrientationEvent.requestPermission(); } catch { /* optional */ }
    }
    return 'granted';
  }
  return 'granted'; // non-iOS: no gesture gate exists
}

// Returns 'granted' | 'denied' | 'prompt' | 'unsupported' | 'unknown'
// Geolocation has no requestPermission(); the prompt fires on the first
// watchPosition call. 'unknown' means the Permissions API can't answer — the
// caller should proceed and let gps.start() trigger (or reveal) the prompt.
export async function ensureLocation() {
  if (!('geolocation' in navigator)) return 'unsupported';
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' });
    return p.state; // 'granted' | 'denied' | 'prompt'
  } catch {
    return 'unknown';
  }
}