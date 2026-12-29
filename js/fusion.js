// Task 6 — complementary-filter speed estimate (design.md → Fusion).
//   per motion sample (dt ≈ 10-16 ms):  v̂ ← v̂ + a_long · dt
//   per valid GPS fix:                  v̂ ← v̂ + k · (v_gps − v̂),  k ≈ 0.15-0.3
// Constants are tuned from driving-test data — pending (POC 2026-12-28 left
// coords.speed unconfirmed while moving; that result sets the anchor strategy).

export function createFusion(settings) {
  // TODO(Task 6): return {updateMotion(t, aLong), updateGpsFix(t, vMs|null),
  // speed(), degraded()} with drift tracking and GPS-suspect pause.
  throw new Error('fusion.createFusion: not implemented (Task 6)');
}