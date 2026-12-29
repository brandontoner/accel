// Task 7 — run state machine (design.md → Run engine and targets):
// IDLE → ARMING → ARMED → RUNNING → COMPLETE/INVALID, standing + rolling
// modes, t0 detection (launch / 60 mph crossing / manual), target tracking
// with sample-pair interpolation, invalidation rules.

export function createEngine(settings, hooks) {
  // TODO(Task 7): return {arm(mode), cancel(), endRun(),
  // on('t0'|'target'|'complete'|'invalid', cb)}.
  throw new Error('runEngine.createEngine: not implemented (Task 7)');
}