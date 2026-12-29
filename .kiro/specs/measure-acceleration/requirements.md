# Requirements Document

## Introduction

**Accel** is a mobile web app (PWA) that measures a car's acceleration performance using
the sensors of the user's iPhone. It runs in Safari on iOS and is served over HTTPS; there
is no native app, App Store listing, or developer-account dependency.

The app measures five performance events:

| Metric | Definition | Mode |
|---|---|---|
| 0–60 mph | Standing start: launch to 60 mph (26.8224 m/s) | Standing |
| 0–100 mph | Standing start: launch to 100 mph (44.704 m/s) | Standing |
| 1000 ft | Standing start: launch to 304.8 m | Standing |
| ¼ mile | Standing start: launch to 402.336 m (1320 ft) | Standing |
| 60–100 mph | Rolling start: 60 mph crossing to 100 mph crossing | Rolling |

A single standing run that passes all targets yields all four standing metrics at once.

Speed and position come from the device GPS (Geolocation API, ~1 Hz fixes on iOS);
high-rate accelerometer data (DeviceMotion API, typically 60–100 Hz) is fused with GPS so
event crossings can be timed to well within one GPS-fix interval. Expected accuracy is
recreational grade (±0.2–0.4 s on speed events), not Dragy/VBOX grade.

### Out of scope (v1)

- 1/8 mile, 33/66/100-ft traps, and flying (rolling-start) distance traps
- Video overlay / drag-race camera integration
- Leaderboards, data sharing, cloud sync, multi-user profiles
- Android-specific tuning (the app should work, but is untested on Android)
- Background or screen-off recording
- Metric units (mph/ft/mi only in v1)

## Requirements

### Requirement 1
**User Story:** As a driver, I want the app to access my iPhone's motion and location
sensors, so that it can measure the car's acceleration and speed.

#### Acceptance Criteria
1. WHEN the user taps the enable-sensors control for the first time AND DeviceMotion
   permission has not been requested THEN the system SHALL call
   `DeviceMotionEvent.requestPermission()` within that user gesture AND SHALL begin
   capturing motion only if the result is "granted".
2. WHEN the user arms a run AND location permission has not been granted THEN the system
   SHALL request geolocation permission and display the resulting permission state.
3. IF motion permission is denied THEN the system SHALL display an explanation with
   instructions to re-enable it in iOS Settings → Safari AND SHALL NOT allow a run to be
   armed.
4. IF location permission is denied THEN the system SHALL display an explanation AND SHALL
   NOT allow a run to be armed.
5. WHILE the app is loaded from a non-secure context the system SHALL display a persistent
   warning that sensors require HTTPS and SHALL disable run arming.

### Requirement 2
**User Story:** As a driver, I want to choose between a standing-start run and a rolling
60–100 run, so that the app times the right event.

#### Acceptance Criteria
1. The system SHALL provide two run modes: Standing (times 0–60 mph, 0–100 mph, 1000 ft,
   and ¼ mile from launch) and Rolling (times 60–100 mph only).
2. WHEN the user selects a run mode THEN the system SHALL display which targets will be
   timed in that run.
3. IF a run is in progress THEN the system SHALL NOT allow the run mode to be changed.

### Requirement 3
**User Story:** As a driver, I want the app to detect my launch automatically, so that I
don't have to react to a start button at the same time as flooring it.

#### Acceptance Criteria
1. WHEN the user arms a standing run AND GPS reported accuracy is worse than 30 m THEN
   the system SHALL hold the run in an "arming — waiting for GPS" state.
2. WHEN fused vehicle speed crosses 1.0 mph upward AND longitudinal acceleration has been
   at least 0.5 m/s² for 0.3 s or more THEN the system SHALL record the launch instant as
   time zero (t0) for the run.
3. WHEN t0 is recorded THEN the system SHALL give audible and visual feedback that timing
   has started.
4. IF the user taps a manual-start override during the launch window THEN the system SHALL
   use the tap instant as t0 and mark the run as manually timed.
5. WHERE launch thresholds are exposed in settings, the system SHALL allow the user to
   adjust the launch speed threshold (default 1.0 mph), the acceleration threshold
   (default 0.5 m/s²), and the sustain duration (default 0.3 s).

### Requirement 4
**User Story:** As a driver, I want my 0–60 and 0–100 mph times measured automatically
during a standing run.

#### Acceptance Criteria
1. WHEN t0 is recorded AND fused speed reaches 60 mph (26.8224 m/s) THEN the system SHALL
   record the crossing instant, interpolated between sensor samples, and compute
   0–60 mph = crossing − t0.
2. WHEN t0 is recorded AND fused speed reaches 100 mph (44.704 m/s) THEN the system SHALL
   record the crossing instant and compute 0–100 mph = crossing − t0.
3. WHEN a speed target is crossed THEN the system SHALL emit an event carrying the
   computed time and display it immediately.

### Requirement 5
**User Story:** As a driver, I want my 1000 ft and ¼ mile times measured from the same
standing run.

#### Acceptance Criteria
1. WHILE a standing run is in progress the system SHALL accumulate distance traveled from
   t0 by integrating GPS positions (haversine between consecutive fixes) refined between
   fixes by accelerometer dead reckoning.
2. WHEN accumulated distance reaches 304.8 m (1000 ft) THEN the system SHALL record the
   crossing instant and compute the 1000 ft time.
3. WHEN accumulated distance reaches 402.336 m (¼ mile) THEN the system SHALL record the
   crossing instant and compute the ¼ mile time.
4. IF GPS fixes stop before a distance target is reached THEN the system SHALL continue
   timing by dead reckoning and mark the affected distance metric as estimated.

### Requirement 6
**User Story:** As a driver, I want a rolling 60–100 mph measurement so I can compare
mid-range acceleration.

#### Acceptance Criteria
1. WHEN the user arms Rolling mode THEN the system SHALL wait for fused speed to cross
   60 mph upward and record that crossing as t0.
2. WHEN rolling t0 is recorded AND fused speed reaches 100 mph THEN the system SHALL
   record the crossing and compute 60–100 mph = crossing − t0.
3. IF speed crosses 60 mph downward while Rolling mode is armed THEN the system SHALL
   re-arm and require a fresh upward crossing before triggering.
4. IF the user taps the manual-start control while speed is at or above 58 mph THEN the
   system SHALL accept the tap as t0 and mark the run as manually timed.

### Requirement 7
**User Story:** As a driver, I want live feedback during a run so I know the app is
working and how the pass is going.

#### Acceptance Criteria
1. WHILE a run is in progress the system SHALL display live speed in mph and elapsed time
   since t0.
2. WHILE a run is in progress the system SHALL display the next un-crossed target and the
   gap to it (speed gap for speed targets, distance gap for distance targets).
3. WHEN any target is crossed THEN the system SHALL play a short beep and flash the
   screen.
4. WHEN all targets for the run mode are crossed OR the user ends the run THEN the system
   SHALL display a run summary containing every recorded time.
5. WHILE a run is in progress the system SHALL keep the screen awake using the Screen Wake
   Lock API and re-acquire the lock after interruptions where supported.

### Requirement 8
**User Story:** As a driver, I want my runs saved and compared so I can track improvements
across mods and driving changes.

#### Acceptance Criteria
1. WHEN a run ends THEN the system SHALL persist it to device local storage, including
   mode, t0 source, event times, computed metrics, and a quality summary (GPS fix count,
   average accuracy, motion sample rate, degraded flag).
2. The system SHALL display a history view listing past runs newest-first with the best
   run for each metric highlighted.
3. IF the user selects a run in history THEN the system SHALL display its full summary.
4. IF the user requests deletion of a run THEN the system SHALL remove it from storage
   after a confirmation step.
5. IF the user requests export THEN the system SHALL download a CSV containing all runs
   and metrics.

### Requirement 9
**User Story:** As a driver, I want the app to tell me when a measurement can't be
trusted, so I don't record garbage results.

#### Acceptance Criteria
1. IF the tab is backgrounded, the screen is locked, or the page is unloaded while a run
   is in progress THEN the system SHALL invalidate the run, display a toast explaining
   why, and not save its metrics.
2. IF motion events gap for more than 0.5 s during a run THEN the system SHALL mark the
   run as degraded and continue recording.
3. IF GPS reported accuracy exceeds 50 m at any point during a run THEN the system SHALL
   mark the run as degraded.
4. The system SHALL exclude invalid runs from storage and best-run calculations, and SHALL
   visually distinguish degraded runs in history.

### Requirement 10
**User Story:** As a driver, I want accurate results I can trust for comparing mods and
driving, with honest limits.

#### Acceptance Criteria
1. Under good conditions (open sky, phone firmly mounted, current iOS Safari) the
   system's 0–60 mph, 0–100 mph, and 60–100 mph times SHALL be within ±0.3 s of the true
   values.
2. The system's 1000 ft and ¼ mile times SHALL correspond to a distance error of at most
   1% of the target distance.
3. The system SHALL sustain accelerometer sampling of at least 50 Hz during a run on
   supported devices.
4. The system SHALL use every GPS fix iOS provides (typically ~1 Hz) without additional
   throttling.
5. The system SHALL operate with the phone mounted in any fixed orientation (portrait or
   landscape, any yaw), auto-calibrating orientation while stationary and re-estimating it
   continuously.

### Requirement 11
**User Story:** As a user, I want to install the app on my iPhone home screen and have it
work at a track without Wi-Fi.

#### Acceptance Criteria
1. The system SHALL be served exclusively over HTTPS.
2. The system SHALL include a web app manifest (name, icons, standalone display) so it can
   be added to the home screen and launched fullscreen.
3. IF the device is offline after a first visit THEN the system SHALL load the app shell
   and assets from the service-worker cache.

### Requirement 12
**User Story:** As a user, I want to understand the limits of phone-based measurement
before I rely on it.

#### Acceptance Criteria
1. WHEN the app is first loaded THEN the system SHALL display a disclaimer stating that
   measurements are recreational estimates from phone sensors, are not a certified timing
   instrument, and that testing should occur only on safe, closed courses or private
   property.
2. IF the user has not acknowledged the disclaimer THEN the system SHALL NOT allow a run
   to be armed.

## Assumptions and open questions

1. **1000 ft** is interpreted as a *standing* start (0 → 304.8 m), consistent with the
   other standing metrics. If a flying/rolling 1000-ft trap is wanted instead, that is a
   v1.x addition.
2. Units are US customary (mph, ft, mi) for v1; metric display is a future option.
3. One phone mount position per session; the app auto-calibrates orientation while
   stationary and re-estimates continuously.
4. 1/8 mile (660 ft) is a trivial extension of the distance machinery — confirm whether
   to pull it into v1.
5. iOS web geolocation is limited to ~1 Hz fixes; the fusion design compensates with
   accelerometer interpolation. Dragy-grade (±0.05 s) accuracy is not achievable on the
   web platform; expected results are recreational grade.