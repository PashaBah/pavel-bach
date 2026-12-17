// Отладка одного свайпа: что делают фильм, прокрутка, точка остановки и «живой» ролик каждые 60 мс.
// node tools/swipetrace.mjs "http://localhost:4173/?dbg=1" [место фильма в «экранах», по умолчанию 0] [сколько свайпов, по умолчанию 1; минус — назад]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = process.argv[2] || 'http://localhost:4173/?dbg=1';
const at = parseFloat(process.argv[3] || '0'), n0 = parseInt(process.argv[4] || '1', 10), count = Math.abs(n0), D = n0 < 0 ? -1 : 1;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9300 + Math.floor(Math.random() * 100);
const dir = mkdtempSync(join(tmpdir(), 'st-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((ok) => { const i = ++id; wait.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
try {
  let u; for (let i = 0; i < 100 && !u; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); u = l.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) {} await sleep(200); }
  ws = new WebSocket(u); await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') console.log('ОШИБКА:', d.params.exceptionDetails.exception?.description?.slice(0, 300)); if (d.id && wait.has(d.id)) { wait.get(d.id)(d.result); wait.delete(d.id); } });
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try{sessionStorage.setItem('pb_peek','1')}catch(e){}" });
  await send('Page.navigate', { url });
  await sleep(5000);
  if (at) { await ev(`window.scrollTo(0, Math.round(${at} * window.__phonk.state().SH))`); await sleep(2500); }
  for (let n = 0; n < count; n++) {
    await ev(`(async () => {
      window.__log = []; const t0 = performance.now();
      const iv = setInterval(() => { const P = window.__phonk, h = P.hold(), a = P.auto(); window.__log.push([Math.round(performance.now() - t0), +P.state().cur.toFixed(3), Math.round(scrollY), h ? h.at.toFixed(3) + (h.reached ? 'R' : '') : '-', a ? a.id : '']); }, 60);
      setTimeout(() => clearInterval(iv), 3300);
      window.__mom = (window.__mom || 0) + 1; const my = window.__mom;
      const el = document.elementFromPoint(195, 500) || document.body, mk = (y) => new Touch({ identifier: 7, target: el, clientX: 195, clientY: y });
      const fire = (type, y) => el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [mk(y)], changedTouches: [mk(y)], bubbles: true, cancelable: true }));
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      const D = ${D}, Y0 = D > 0 ? 650 : 250;
      fire('touchstart', Y0);
      for (let k = 1; k <= 8; k++) { await w(12.5); window.scrollBy(0, D * 260 / 8); fire('touchmove', Y0 - D * 260 * k / 8); }
      fire('touchend', Y0 - D * 260);
      let v = 2.6, t = performance.now();
      (async () => { while (v > 0.02 && window.__mom === my) { await w(16); const q = performance.now(), d = q - t; t = q; window.scrollBy(0, D * v * d); v *= Math.pow(0.998, d); } })();
    })()`);
    await sleep(3400);
    console.log(`— свайп ${n + 1}: время, фильм, прокрутка, точка (R — дошёл), ролик`);
    for (const r of (await ev('window.__log')).filter((_, k) => k % 3 === 0)) console.log('  ', r.join('  '));
  }
} finally { try { ws.close(); } catch (e) {} chrome.kill('SIGKILL'); await sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch (e) {} }
