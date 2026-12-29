# Implementation Plan

Tasks are ordered so the riskiest unknown — real sensor behavior on the user's iPhone —
is validated first (Tasks 1–2), then the engine is built and unit-tested against
synthetic data (Tasks 3–8, 12), then UI and installability (Tasks 9–11), and finally
documentation (Task 13). Field validation is described in `design.md` → Testing Strategy
rather than as a task.

- [ ] 1. Scaffold the PWA project
  - [x] 1.1 Create `index.html`, `css/app.css`, `js/` ES-module skeleton, and empty screen stubs (main, live, summary, history, settings)
  - [x] 1.2 Add `manifest.webmanifest`, icons, and standalone display metadata; document local dev-server usage and the HTTPS requirement for sensors
  - _Requirements: 11.1, 11.2_
- [ ] 2. Build the sensor-check diagnostic page and validate on the user's iPhone
  - [x] 2.1 Implement/extend `poc/sensor-check.html`: gesture-gated motion permission, live motion rate (Hz), gravity-removed acceleration, orientation readouts, GPS speed/accuracy/heading/fix-rate
  - [x] 2.2 Serve over HTTPS (GitHub Pages or equivalent), run on the iPhone, and record observed motion/GPS rates in the spec as fusion constants
  - _Requirements: 1.1, 1.2, 10.3, 10.4_
- [ ] 3. Implement the permissions module (`js/permissions.js`)
  - [x] 3.1 Gesture-gated `DeviceMotionEvent.requestPermission()` flow with granted/denied state exposure
  - [x] 3.2 Geolocation permission request and state display; denied-state messaging for both sensors
  - [x] 3.3 Non-secure-context detection banner that disables arming
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_
- [ ] 4. Implement motion capture and attitude estimation (`js/motion.js`)
  - [x] 4.1 Subscribe to `devicemotion`/`deviceorientation`; low-pass gravity estimate while stationary; gravity-removed linear acceleration
  - [ ] 4.2 Device→earth rotation from alpha/beta/gamma; longitudinal acceleration along GPS course with stationary compass-axis fallback
  - [x] 4.3 Expose measured sample rate; flag gaps > 0.5 s
  - _Requirements: 9.2, 10.5, 3.2_
- [ ] 5. Implement the GPS module (`js/gps.js`)
  - [x] 5.1 `watchPosition` with high accuracy, zero caching; emit all fixes without throttling
  - [ ] 5.2 Accuracy gating (>50 m excluded from fusion), `coords.speed` vs position-delta sanity check, course exposure
  - _Requirements: 9.3, 10.4_
- [ ] 6. Implement speed fusion (`js/fusion.js`)
  - [ ] 6.1 Complementary filter: integrate `a_long` at motion rate, anchor toward GPS speed with tunable k
  - [ ] 6.2 Drift/degradation tracking (GPS-suspect pause, dead-reckoning-only mode)
  - [ ] 6.3 Unit tests: synthetic constant-acceleration drives assert v̂ tracks truth within tolerance with and without GPS dropouts
  - _Requirements: 10.1, 10.3_
- [ ] 7. Implement the run engine (`js/runEngine.js`)
  - [ ] 7.1 State machine: IDLE → ARMING → ARMED → RUNNING → COMPLETE/INVALID with cancellation paths
  - [ ] 7.2 Standing mode: arming fix gate (≤30 m, 10 s timeout), automatic launch detection with configurable thresholds, manual t0 override
  - [ ] 7.3 Rolling mode: upward 60 mph crossing as t0 with downward-crossing hysteresis and manual tap at ≥58 mph
  - [ ] 7.4 Target tracking with sample-pair interpolation for speed and distance crossings; event emission
  - [ ] 7.5 Invalidation: backgrounding/screen-lock/unload mid-run; motion-gap degradation
  - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5, 4.1, 4.2, 4.3, 5.1, 5.2, 5.3, 5.4, 6.1, 6.2, 6.3, 6.4, 9.1, 9.2_
- [ ] 8. Implement metrics and storage (`js/metrics.js`, `js/storage.js`)
  - [ ] 8.1 Distance accumulation: haversine between fixes + dead-reckoning interpolation between fixes; estimated-flag propagation
  - [ ] 8.2 Metric computation from events (0–60, 0–100, 1000 ft, ¼ mile, 60–100) with unit conversions
  - [ ] 8.3 Run persistence to localStorage (cap 200, prune-oldest, quota handling), Run/Settings data model per design.md
  - [ ] 8.4 Best-run computation and CSV export
  - _Requirements: 5.1, 5.4, 8.1, 8.2, 8.5_
- [ ] 9. Implement the live run UI
  - [ ] 9.1 Live speed (mph) + elapsed timer + next-target gap display driven by engine events
  - [ ] 9.2 Beep (WebAudio) and screen flash on target crossing; t0-started feedback; END control
  - [ ] 9.3 Screen Wake Lock acquisition and re-acquisition after interruptions
  - _Requirements: 3.3, 4.3, 7.1, 7.2, 7.3, 7.4, 7.5_
- [ ] 10. Implement summary, history, settings, and disclaimer UI
  - [ ] 10.1 Run summary sheet listing all recorded times for the run
  - [ ] 10.2 History view: newest-first list, per-metric bests highlighted, degraded flag styling, detail view, delete-with-confirmation, CSV export button
  - [ ] 10.3 Settings screen: launch thresholds, fusion k, disclaimer re-show
  - [ ] 10.4 First-load disclaimer modal with acknowledgment gating arming
  - _Requirements: 3.5, 7.4, 8.2, 8.3, 8.4, 12.1, 12.2_
- [ ] 11. Complete PWA installability and offline support
  - [ ] 11.1 Verify manifest/icons and Add-to-Home-Screen fullscreen launch on iOS
  - [ ] 11.2 Service worker caching the app shell for offline use after first visit
  - _Requirements: 11.2, 11.3_
- [ ] 12. Build the engine/metrics unit-test suite with synthetic runs
  - [ ] 12.1 Constant-acceleration standing runs (e.g., 0–60 in 4.2 s) asserting all four standing metrics within tolerance
  - [ ] 12.2 Rolling-run tests incl. hysteresis and manual t0
  - [ ] 12.3 Degradation/invalidation tests: GPS dropout, motion gap, backgrounding, poor accuracy
  - [ ] 12.4 Replay harness for recorded real-run JSON
  - _Requirements: 4.1, 4.2, 5.2, 5.3, 6.2, 9.1, 9.4_
- [ ] 13. Write README and usage documentation
  - [ ] 13.1 Hosting setup (GitHub Pages), phone-mount guidance, how to read results
  - [ ] 13.2 Accuracy caveats section (recreational grade, conditions that degrade results) and disclaimer copy
  - _Requirements: 10.1, 10.2, 12.1_