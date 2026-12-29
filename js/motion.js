// Task 4 — DeviceMotion/DeviceOrientation capture, gravity removal, attitude,
// and longitudinal acceleration along GPS course (design.md → Sensor pipeline).

export async function start() {
  // TODO(Task 4): subscribe to devicemotion/deviceorientation; initialize the
  // gravity estimate from the FIRST sample (no hardcoded guess — device-frame
  // gravity sign varies with mount orientation); low-pass (~0.7 s) while
  // stationary; rotate linear accel into earth frame; expose a_long along GPS
  // course with a stationary compass-axis fallback (Req 10.5).
  throw new Error('motion.start: not implemented (Task 4)');
}

export function getForwardAccel() {
  // TODO(Task 4): earth-frame longitudinal acceleration, m/s².
  throw new Error('motion.getForwardAccel: not implemented (Task 4)');
}

export function getSampleRateHz() {
  // TODO(Task 4): measured steady-state event rate (Req 10.3).
  return 0;
}