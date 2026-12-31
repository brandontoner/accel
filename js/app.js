// Accel bootstrap — wires the UI shell only. The engine modules (permissions,
// motion, gps, fusion, runEngine, metrics, storage) land with Tasks 3–8; this
// file owns startup + the secure-context check (Req 1.5) for now.
import { initUI, bindSensorControls, bindRunControls } from './ui.js';

initUI();
bindSensorControls();
bindRunControls();

if (!window.isSecureContext) {
  document.getElementById('secureWarn').hidden = false;
}