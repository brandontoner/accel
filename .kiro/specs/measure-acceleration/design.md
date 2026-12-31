# Design Document

## Overview

Accel is a single-page PWA that measures vehicle acceleration events (0–60, 0–100,
1000 ft, ¼ mile, 60–100) from an iPhone mounted in the car. It combines two sensor
streams available to iOS Safari:

- **Geolocation API** — GPS position, Doppler-derived speed, heading, accuracy (~1 Hz
  fixes; iOS imposes this rate on web pages *and* native apps alike).
- **DeviceMotion / DeviceOrientation APIs** — accelerometer (typically 60–100 Hz) and
  device attitude.

Neither stream alone is good enough: GPS fixes are too sparse to time a 60 mph crossing
precisely, and accelerometer integration drifts. The design fuses them — GPS anchors
absolute speed and distance, the accelerometer interpolates between fixes — producing
sub-0.5 s event timings.

### Approach decision: PWA vs native iOS app

| Criterion | PWA (chosen) | Native (Swift + CoreMotion/CoreLocation) |
|---|---|---|
| Dev machine | Any OS (user is on Windows) | macOS + Xcode required |
| Distribution | URL (GitHub Pages etc.) | App Store ($99/yr) or sideloading |
| Accelerometer | DeviceMotion, ~60–100 Hz | CMMotionManager, up to 100 Hz+ |
| GPS rate | Geolocation ~1 Hz | Core Location ~1 Hz (same iOS cap) |
| Time to first version | Low (HTML/JS, no build step needed) | High (first-ever iOS project) |
| Accuracy ceiling | Recreational grade | Same GPS cap; marginal gain |

The accuracy-critical path (GPS fix rate) is capped by iOS at ~1 Hz for both approaches,
so a native app buys little. **Decision: PWA.** Revisit native only if the device POC
(Task 2 in `tasks.md`) shows web sensor access is materially worse than expected.

### Expected accuracy (honest limits)

- Speed events (0–60, 0–100, 60–100): ±0.2–0.4 s under good conditions.
- Distance events (1000 ft, ¼ mile): ≤1% distance error on straight courses.
- This is recreational grade — fine for tracking improvements and comparing mods, not a
  substitute for a VBOX/Dragy. The UI states this (Requirement 12).

## Architecture

```mermaid
flowchart LR
    DM["devicemotion events<br/>60-100 Hz"] --> M["motion.js<br/>attitude + gravity removal<br/>+ longitudinal accel"]
    DO["deviceorientation events"] --> M
    GPS["navigator.geolocation<br/>watchPosition (~1 Hz)"] --> G["gps.js<br/>fix filtering + course"]
    M --> F["fusion.js<br/>speed estimate (complementary filter)"]
    G --> F
    G --> E["runEngine.js<br/>state machine, t0 detection,<br/>target crossings"]
    F --> E
    M --> E
    E --> MT["metrics.js<br/>distance accumulation,<br/>crossing interpolation"]
    E --> UI["ui.js<br/>live display, summary, history"]
    MT --> UI
    E --> ST["storage.js<br/>runs (localStorage) + CSV export"]
    ST --> UI
```

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> ARMING: START tapped (standing) / ROLLING armed
    ARMING --> ARMED: valid GPS fix (accuracy <= 30 m)
    ARMING --> IDLE: no fix within 10 s / user cancels
    ARMED --> RUNNING: t0 detected (launch / 60 mph crossing / manual tap)
    RUNNING --> COMPLETE: all targets crossed or END tapped
    RUNNING --> INVALID: backgrounded / screen locked / motion gap > 0.5 s
    ARMED --> IDLE: user cancels
    COMPLETE --> IDLE: summary dismissed (run saved)
    INVALID --> IDLE: toast dismissed (run discarded)
```

### Sensor pipeline

**Motion (`motion.js`).** On iOS, `event.accelerationIncludingGravity` *includes* gravity
(unlike Android's `acceleration`), so gravity is estimated by low-pass filtering (~0.7 s
time constant, renormalized to standard g) and subtracted per sample. The filter is
initialized from the first sample rather than a hardcoded guess, since the device-frame
gravity sign varies with mount orientation. It **tracks device orientation whenever no run
is active** — re-orienting the phone re-calibrates it — and freezes during a run except for
tiny stationary corrections (re-estimating gravity under acceleration would eat the signal).
A residual-magnitude-only freeze was the first attempt and was wrong: re-orienting the phone
while idle left gravity stuck at the old orientation and |a| read √2·g ≈ 13.9 m/s² (caught
in the field, now regression-tested).
`deviceorientation` (alpha/beta/gamma) yields the device→earth rotation matrix; the
gravity-removed acceleration is rotated into earth frame. The longitudinal component
`a_long` is taken along the direction of travel:

- Primary: GPS `coords.heading` (course) — available once the car is creeping.
- Fallback while nearly stationary: compass-derived mount axis (alpha) from the
  stationary calibration phase.

Because attitude is re-estimated continuously, mount slip self-corrects once moving.

**GPS (`gps.js`).** `watchPosition` with `enableHighAccuracy: true, maximumAge: 0`. Every
fix iOS delivers is kept (Requirement 10.4). Fixes with accuracy > 50 m are excluded from
fusion but counted for quality stats. Sanity checking is **fix-to-fix**, not fix-to-v̂: a
closely-spaced fix (<2 s) whose speed jumps >12 m/s from the last accepted fix is multipath
and is rejected; across a ≥2 s gap (GPS dropout) the next fix is always accepted, since the
speed may have legitimately changed. (An earlier fix-to-v̂ mismatch rule false-froze the
estimate during normal convergence lag — v̂ trails GPS while the axis sign locks — caught by
unit test; see Testing Strategy.)

**Fusion (`fusion.js`).** Complementary filter on speed:

```
per motion sample (dt ≈ 10-16 ms):   v̂ ← v̂ + a_long · dt
per accepted GPS fix:                v̂ ← v̂ + k · (v_gps − v̂),   k ≈ 0.5 (tune on device)
```

Accelerometer bias (~0.02 m/s²) accumulates to ~0.2 m/s over 10 s; GPS anchoring bounds
that drift. Between fixes, `v̂` also drives dead reckoning for distance interpolation.
k ≈ 0.5 (higher than the originally sketched 0.15–0.3) tracks the accurate Doppler speed
tightly despite the ~1 Hz fix rate; the accelerometer supplies the high-rate shape between
fixes. The forward-axis sign for `a_long` self-calibrates against the GPS speed derivative
(`deriveForwardAccel`); the derivative window must span ≥2 fixes (3 s) or it never sees two
points at ~1 Hz and the sign never locks (unit-test-caught).

### Run engine and targets

The engine owns the state machine above. In **Standing** mode it detects t0 at the **onset
of sustained acceleration** (|a_long| ≥ 0.5 m/s² held 0.3 s; t0 is timestamped at the onset,
the true launch instant), or a manual tap. (Refined by unit testing: an earlier
fused-speed-crossing trigger was unreliable because v̂ lags ~1 s while the forward-axis sign
locks, mis-timing t0 by up to ~1 s.) It then tracks four speed/distance targets. In
**Rolling** mode t0 is the upward 60 mph crossing (with hysteresis: a downward crossing
re-arms; a manual tap at ≥ 58 mph is accepted).

**Crossing detection:** for each target, find the sample pair bracketing the threshold
and linearly interpolate the crossing instant — resolution ±10–16 ms from the motion
rate, dominated instead by sensor noise (±0.2–0.3 s total).

**Distance:** at each fix, `s` accumulates haversine distance from the t0 fix; between
fixes `s(t) = s_fix + ∫v̂ dt` (monotonic), correcting toward the GPS cumulative value when
a new fix lands. Distance-target crossings are interpolated the same way. Chord
underestimation on curves is mitigated by flagging runs whose heading deviates > 5°
(straight-course assumption).

## Components and Interfaces

| Module | Responsibility | Key interface (sketch) |
|---|---|---|
| `permissions.js` | Motion + geolocation permission state machine | `ensureMotion(): Promise<'granted'\|'denied'>`, `ensureLocation(): Promise<PermissionState>` |
| `motion.js` | DeviceMotion/DeviceOrientation capture, gravity removal, attitude, `a_long` | `start(): Promise<void>`, `getForwardAccel(): number`, `getSampleRateHz(): number` |
| `gps.js` | watchPosition, fix filtering, course | `start(): void`, `onFix(cb: (fix: GpsFix) => void)`, `getCourse(): {headingDeg, speedMs} \| null` |
| `fusion.js` | Speed estimate v̂, drift tracking | `createFusion(): {updateMotion(t, aLong), updateGpsFix(t, vMs\|null), speed(): number, degraded(): boolean}` |
| `runEngine.js` | State machine, modes, t0 detection, target tracking, invalidation | `createEngine(settings, hooks)`, `arm(mode)`, `cancel()`, `endRun()`, `on('t0'\|'target'\|'complete'\|'invalid', cb)` |
| `metrics.js` | Pure functions: distance accumulation, crossing times, unit conversion | `computeMetrics(run): Metrics`, `crossingTime(samples, threshold): number \| null` |
| `storage.js` | localStorage runs, settings, best-run computation, CSV export | `saveRun(run)`, `listRuns(): Run[]`, `bests(): Record<MetricKey, Run>`, `exportCsv(): string`, `deleteRun(id)` |
| `ui.js` | Screens: main/arm, live run, summary, history, settings, disclaimer | renders from engine events + storage |

No framework, no build step: ES modules served statically. (If Kiro's implementation
prefers a bundler, that is an implementation detail; the module boundaries above hold.)

## Data Models

```ts
GpsFix  = { t: number /*epoch ms*/, lat: number, lon: number,
            speedMs: number | null, accuracyM: number,
            headingDeg: number | null, altM: number | null }

Run = {
  id: string                 // uuid
  startedAt: string          // ISO, arm time
  endedAt: string
  mode: 'standing' | 'rolling'
  t0: { at: number, source: 'auto' | 'manual', speedMs: number }
  events: {                  // epoch ms of each crossing
    t60?: number, t100?: number, ft1000?: number, quarterMi?: number
  }
  metrics: {                 // seconds, derived from events − t0
    mph0to60?: number, mph0to100?: number, ft1000?: number,
    quarterMi?: number, mph60to100?: number
  }
  distanceEstimate: boolean  // true if any distance metric relied on dead reckoning only
  quality: {
    gpsFixes: number, avgAccuracyM: number, motionHz: number,
    maxHeadingDeviationDeg: number, degraded: boolean
  }
  track?: Array<{ t: number, v: number, s: number, lat?: number, lon?: number }>
         // downsampled (~2 Hz + events), capped; omitted if it would bloat storage
}

Settings = {
  launchSpeedThresholdMs: 0.447,   // 1.0 mph
  launchAccelThreshold: 0.5,       // m/s²
  launchAccelSustainMs: 300,
  fusionK: 0.2,
  disclaimerAcked: boolean
}
```

**localStorage keys:** `accel.runs` (array, capped at 200 runs; oldest pruned first),
`accel.settings`, `accel.disclaimerAck`. No backend; all data stays on device.

## Error Handling

| Failure | Detection | Response |
|---|---|---|
| Motion permission denied | `requestPermission()` result | Explanatory screen with iOS Settings instructions; arming blocked (Req 1.3) |
| Location permission denied | Permissions API / error callback | Explanatory screen; arming blocked (Req 1.4) |
| Non-secure context | `window.isSecureContext === false` | Persistent banner; arming disabled (Req 1.5) |
| No GPS fix when arming | No fix ≤30 m accuracy within 10 s | Abort arming, "waiting for GPS" toast (Req 3.1) |
| GPS lost mid-run | No fix for >5 s | Continue dead reckoning; distance metrics flagged estimated (Req 5.4). Threshold is 5 s, not 3 s: the POC measured 0.45 Hz fixes while parked — iOS legitimately gaps fixes when stationary |
| Tab backgrounded / screen locked / unload | `visibilitychange`, `pagehide` | Run invalidated, toast, not saved (Req 9.1) |
| Motion event gap | Timestamps between `devicemotion` events | >0.5 s → degraded flag (Req 9.2) |
| Poor GPS accuracy mid-run | `fix.accuracyM > 50` | Degraded flag (Req 9.3) |
| Course not straight | Cumulative heading deviation > 5° | Degraded flag (distance chord error) |
| Storage quota exceeded | `QuotaExceededError` on save | Prune oldest degraded runs, retry once; else notify user |
| Wake Lock unavailable | API missing or `request()` rejects | Continue; one-time note that screen may sleep |
| `coords.speed` null on first fixes | Fix field check | Fusion runs on dead reckoning until first valid speed |

## Testing Strategy

1. **Synthetic unit tests (core correctness).** Simulate constant-acceleration runs
   (e.g., 0–60 mph in 4.2 s → a = 6.386 m/s²) at 100 Hz motion + 1 Hz GPS through
   `fusion.js` and `runEngine.js`; assert crossing times within ±20 ms of truth. Cover
   rolling mode, hysteresis, manual t0, and every invalidation path.
2. **Replay harness.** Real runs recorded as JSON (event stream) replayed through the
   engine for regression testing after fusion/threshold tuning.
3. **Device POC before engine work.** `poc/sensor-check.html` measures the *actual*
   motion rate, GPS fix rate, and `coords.speed` availability on the user's iPhone;
   observed numbers set the fusion constants and validate the whole approach (this is
   the riskiest unknown and is deliberately Task 2).

   **POC results (2026-12-28, iPhone/Safari):** motion permission flow works end-to-end;
   steady event rate ≈ 53.5 Hz (session average); gravity-removed residual at rest
   ±0.02 m/s² — better than the ~0.02 m/s² *bias* budgeted above (this is random noise,
   which partially cancels in integration; true bias is measured in field validation).
   GPS while parked: accuracy 7.6 m, 0.45 Hz session fix rate, altitude 141.4 m.
   `coords.speed` and `heading` were null while parked — expected. **Driving test
   (2026-12-29, in-car):** `coords.speed` populates reliably while moving —
   28.3 m/s (63.3 mph) @ 2.1 m accuracy and 29.4 m/s (65.7 mph) @ 13.9 m accuracy
   captured on the live app; motion held 50–58 Hz. The GPS-anchor fusion strategy is
   confirmed. Two design refinements follow: (1) `fusionK ≈ 0.2` is the starting
   anchor constant; (2) the forward-axis sign for `a_long` is resolved by
   self-calibration against the GPS speed derivative (`deriveForwardAccel`) rather
   than magnetometer/attitude math — mount orientation is unknown and the GPS
   derivative pins the travel direction, so no compass is required.
4. **Field validation (manual, documented here rather than as a Kiro task).** Real runs
   compared against a reference (published times or a second device); tune `fusionK` and
   launch thresholds; record achieved accuracy in the README.
5. **Accuracy budget.** Motion 60–100 Hz → interpolation resolution ±10–16 ms; accel bias
   ~0.02 m/s² → ~0.2 m/s speed drift over 10 s (bounded by GPS anchoring); GPS 1 Hz,
   ±5–10 m open sky → <0.5% distance error on straights. Expected overall: recreational
   grade, matching Requirement 10.