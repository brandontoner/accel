// Task 3 — permission flows per design.md → Error Handling.
// ensureMotion MUST be called directly from a user gesture on iOS (Req 1.1):
// DeviceMotionEvent.requestPermission() is rejected outside a gesture.

export function checkSecureContext() {
  return window.isSecureContext;
}

export async function ensureMotion() {
  // TODO(Task 3): gesture-gated DeviceMotionEvent.requestPermission();
  // return 'granted' | 'denied' and surface denied-state messaging (Req 1.3).
  throw new Error('permissions.ensureMotion: not implemented (Task 3)');
}

export async function ensureLocation() {
  // TODO(Task 3): geolocation permission request + state display (Req 1.2, 1.4).
  throw new Error('permissions.ensureLocation: not implemented (Task 3)');
}