// UI shell: tab-bar navigation, disclaimer gating (Req 12), sensor status lines.
// Live-run display, summary sheet, and history rendering land with Tasks 9–10.

// iOS: localStorage access can throw SecurityError when "Block All Cookies" is on
// (and quota errors in some private-browsing modes). Never let storage failures
// break the UI — fall back to an in-memory store for the session.
const memoryStore = new Map();
function storeGet(key) {
  try { return localStorage.getItem(key); }
  catch { return memoryStore.get(key) ?? null; }
}
function storeSet(key, value) {
  memoryStore.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* session-only */ }
}

export function initUI() {
  document.querySelectorAll('#tabbar .tab').forEach(btn =>
    btn.addEventListener('click', () => showScreen(btn.dataset.screen)));

  // Disclaimer gate — arming stays disabled until acknowledged (Req 12.2).
  if (!storeGet('accel.disclaimerAck')) {
    document.getElementById('disclaimer').hidden = false;
  }
  document.getElementById('ackDisclaimer').addEventListener('click', () => {
    storeSet('accel.disclaimerAck', '1');
    document.getElementById('disclaimer').hidden = true;
  });
}

export function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => { s.hidden = s.id !== id; });
  document.querySelectorAll('#tabbar .tab').forEach(t =>
    t.classList.toggle('active', t.dataset.screen === id));
}

export function setSensorStatus(which, text, cls = '') {
  const el = document.getElementById(which === 'motion' ? 'stMotion' : 'stGps');
  if (!el) return;
  el.textContent = text;
  el.className = 'v ' + cls;
}