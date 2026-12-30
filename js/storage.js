// Task 8 — localStorage runs/settings, best-run computation, CSV export
// (design.md → Data Models). Keys: accel.runs (cap 200, prune-oldest),
// accel.settings, accel.disclaimerAck. No backend; all data stays on device.
// Storage failures (iOS "Block All Cookies", private-mode quota) degrade to
// in-memory session state rather than throwing (mirrors ui.js store helpers).

const RUNS_KEY = '***';
const SETTINGS_KEY = '***';
const MAX_RUNS = 200;
const METRIC_KEYS = ['mph…060', 'mph…100', 'ft1000', 'quarterMi', 'mph…100'];

const memory = { runs: null, settings: null };

function readRaw(key) {
  try { return localStorage.getItem(key); } catch { return memory[key === RUNS_KEY ? 'runs' : 'settings']; }
}
function writeRaw(key, value) {
  try { localStorage.setItem(key, value); } catch { /* quota / blocked — memory copy already kept */ }
}

export function listRuns() {
  const raw = readRaw(RUNS_KEY);
  if (!raw) return [];
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function saveRun(run) {
  const runs = listRuns();
  runs.unshift(run);                       // newest first
  while (runs.length > MAX_RUNS) runs.pop();
  const json = JSON.stringify(runs);
  memory.runs = json;
  writeRaw(RUNS_KEY, json);
  return run;
}

export function deleteRun(id) {
  const json = JSON.stringify(listRuns().filter(r => r.id !== id));
  memory.runs = json;
  writeRaw(RUNS_KEY, json);
}

// Best (lowest) time per metric; invalid runs are never stored, degraded runs
// are excluded here (Req 9.4).
export function bests() {
  const best = {};
  for (const r of listRuns()) {
    if (r.quality && r.quality.degraded) continue;
    for (const k of METRIC_KEYS) {
      const v = r.metrics && r.metrics[k];
      if (v == null) continue;
      if (best[k] == null || v < best[k].seconds) best[k] = { id: r.id, seconds: v };
    }
  }
  return best;
}

export function exportCsv() {
  const header = 'id,startedAt,mode,mph0to60,mph0to100,ft1000,quarterMi,mph60to100,degraded,distanceEstimated\n';
  const rows = listRuns().map(r => [
    r.id, r.startedAt, r.mode,
    r.metrics?.mph0to60 ?? '', r.metrics?.mph0to100 ?? '', r.metrics?.ft1000 ?? '',
    r.metrics?.quarterMi ?? '', r.metrics?.mph60to100 ?? '',
    r.quality?.degraded ? 1 : 0, r.distanceEstimated ? 1 : 0,
  ].join(',')).join('\n');
  return header + rows;
}

export function loadSettings() {
  const raw = readRaw(SETTINGS_KEY);
  if (!raw) return {};
  try { return JSON.parse(raw) || {}; } catch { return {}; }
}

export function saveSettings(s) {
  const json = JSON.stringify(s);
  memory.settings = json;
  writeRaw(SETTINGS_KEY, json);
}