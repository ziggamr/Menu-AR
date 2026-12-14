/**
 * On-screen mobile diagnostic logger (#ar-debug-box) mounted directly on document.body
 * with a fixed "AR Debug" toggle button, auto-shown when ?debug=1 or ?ar_fallback=1.
 */
const lines: string[] = [];
let logPre: HTMLPreElement | null = null;
let debugBox: HTMLDivElement | null = null;

export function logAR(msg: string): void {
  const ts = new Date().toISOString().slice(11, 19);
  const entry = `[${ts}] ${msg}`;
  lines.push(entry);
  if (lines.length > 60) lines.shift();
  if (logPre) {
    logPre.textContent = lines.join('\n');
    logPre.scrollTop = logPre.scrollHeight;
  }
}

export function initDebugUI(onTestAstronaut: () => void): void {
  const qs = new URLSearchParams(window.location.search);
  if (qs.get('debug') !== '1') return;

  logAR(`Booted at ${new Date().toISOString()}`);

  debugBox = document.createElement('div');
  debugBox.id = 'ar-debug-box';
  debugBox.hidden = false;
  debugBox.style.cssText =
    'position:fixed;bottom:0;left:0;right:0;z-index:2147483646;background:rgba(15,12,9,0.96);color:#00ff88;border-top:1px solid #00ff88;padding:10px 12px env(safe-area-inset-bottom,12px);font-family:monospace;font-size:11px;max-height:42vh;display:flex;flex-direction:column;gap:8px;box-shadow:0 -8px 24px rgba(0,0,0,0.65);';

  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;';

  const title = document.createElement('strong');
  title.textContent = 'AR Diagnostics';
  bar.appendChild(title);

  const btnGroup = document.createElement('div');
  btnGroup.style.cssText = 'display:flex;gap:6px;';

  const astroBtn = document.createElement('button');
  astroBtn.type = 'button';
  astroBtn.textContent = 'Test Official Google Astronaut Model';
  astroBtn.style.cssText =
    'background:#00ff88;color:#111;border:0;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;';
  astroBtn.addEventListener('click', onTestAstronaut);
  btnGroup.appendChild(astroBtn);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Hide';
  closeBtn.style.cssText =
    'background:transparent;color:#fff;border:1px solid rgba(255,255,255,0.3);border-radius:6px;padding:4px 8px;font-size:11px;cursor:pointer;';
  closeBtn.addEventListener('click', () => {
    if (!debugBox) return;
    debugBox.hidden = true;
    debugBox.style.display = 'none';
  });
  btnGroup.appendChild(closeBtn);

  bar.appendChild(btnGroup);
  debugBox.appendChild(bar);

  logPre = document.createElement('pre');
  logPre.style.cssText =
    'margin:0;overflow:auto;white-space:pre-wrap;word-break:break-all;color:#e7dfd5;flex:1;min-height:60px;';
  logPre.textContent = lines.join('\n');
  debugBox.appendChild(logPre);

  document.body.appendChild(debugBox);

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.id = 'ar-debug-toggle';
  toggleBtn.textContent = 'AR Debug';
  toggleBtn.style.cssText =
    'position:fixed;top:12px;right:12px;z-index:2147483647;background:#111;color:#00ff88;border:1px solid #00ff88;padding:6px 10px;border-radius:999px;font:700 12px monospace;cursor:pointer;';
  toggleBtn.addEventListener('click', () => {
    if (!debugBox) return;
    const next = debugBox.hidden;
    debugBox.hidden = !next;
    debugBox.style.display = next ? 'flex' : 'none';
  });
  document.body.appendChild(toggleBtn);
}
