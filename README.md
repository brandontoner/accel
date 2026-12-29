# Accel

Measure your car's acceleration performance from an iPhone: **0–60 mph, 0–100 mph, 1000 ft,
¼ mile, and 60–100 mph**. A mobile web app (PWA) — no App Store, no Mac, no developer
account. Runs in Safari on iOS, served over HTTPS.

One standing-start run yields four metrics at once (0–60, 0–100, 1000 ft, ¼ mile);
a rolling run measures 60–100.

## Status

🔨 **In progress** — Tasks 1–2 done; sensor acquisition (Tasks 3–5 core) live:
enable-motion / start-GPS buttons with the iOS permission flow and status
readouts. Run timing engine (Tasks 6–8) next. Live at
https://brandontoner.github.io/accel/

- Feature spec (Kiro format): [`.kiro/specs/measure-acceleration/`](.kiro/specs/measure-acceleration/)
  - `requirements.md` — user stories + EARS acceptance criteria
  - `design.md` — architecture, sensor fusion, data models, testing strategy
  - `tasks.md` — implementation plan with requirement traceability
- [`poc/sensor-check.html`](poc/sensor-check.html) — diagnostic page to validate sensor
  access on a real iPhone **before** any app code is written.

## Try the sensor check now

The core feasibility question is "what do iOS Safari's motion and geolocation APIs actually
give me on my phone?" The POC answers it empirically:

1. Serve the `poc/` folder over HTTPS — easiest path: push this repo to GitHub and enable
   Pages (or drop the file on any static host).
2. Open the page in Safari on the iPhone and tap the two buttons.
3. Check: motion event rate (Hz), gravity-removed acceleration tracking, GPS fix rate,
   and whether `coords.speed` is populated.

Record the observed rates; they feed the fusion constants in the design doc.

## Running locally

`python -m http.server 8000` from the repo root, then open http://localhost:8000 —
`localhost` counts as a secure context, so the UI shell runs. Real sensor testing needs
the HTTPS Pages URL above; pushing to `main` redeploys it automatically.

## Next step

Work through `tasks.md` in order (Task 1 scaffold ✅; Tasks 3–5 don't need the driving
test, Task 6 fusion constants do). The spec is Kiro-format but doesn't require Kiro —
any agent or human can implement directly from `requirements.md` → `design.md` →
`tasks.md`.