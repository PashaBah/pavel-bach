// Проверка остановок при резком свайпе (js/new/main.js, «остановки»). Chrome без окна как телефон; касание и инерция
// имитируются внутри страницы: TouchEvent + scrollBy с затуханием 0,998 за мс (как в iOS); новое касание обрывает инерцию.
// «Немой» свайп — разгон прокрутки без касаний: так iPhone ведёт себя, когда страницу ловят пальцем во время инерции
// (это касание Safari сайту не отдаёт). Запуск: node tools/flingtest.mjs "http://localhost:4173/?dbg=1&stops"
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = process.argv[2] || 'http://localhost:4173/?dbg=1&stops';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9700 + Math.floor(Math.random() * 200);
const dir = mkdtempSync(join(tmpdir(), 'fl-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const wait = new Map();
const send = (method, params = {}) => new Promise((ok, no) => { const i = ++id; wait.set(i, [ok, no]); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.value;
try {
  let u; for (let i = 0; i < 150 && !u; i++) { try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); u = l.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch (e) {} await sleep(200); }
  ws = new WebSocket(u); await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; console.log('ОШИБКА СТРАНИЦЫ:', (x.exception && x.exception.description || x.text).slice(0, 300)); }
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') console.log('console.error:', JSON.stringify(d.params.args.map((a) => a.description || a.value)).slice(0, 300));
    if (d.id && wait.has(d.id)) { const [ok, no] = wait.get(d.id); wait.delete(d.id); d.error ? no(new Error(d.error.message)) : ok(d.result); }
  });
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "try{sessionStorage.setItem('pb_peek','1')}catch(e){}" });
  await send('Page.navigate', { url });
  await sleep(5000);
  const st = async (label) => {
    const r = await ev(`(()=>{const s=window.__phonk.state(); const on=document.getElementById('creds').style.visibility!=='hidden'; const vis=on?[...document.querySelectorAll('.cred')].filter(e=>e.style.visibility!=='hidden'&&+e.style.opacity>0.9).map(e=>(e.querySelector('b')||e).textContent.replace(/\\s+/g,' ').slice(0,22)):[]; const ch=[...document.querySelectorAll('.chapter')].filter(e=>+getComputedStyle(e).opacity>0.9&&getComputedStyle(e).visibility!=='hidden').map(e=>e.dataset.scene); return {cur:+s.cur.toFixed(3), y:Math.round(scrollY), creds:vis, chapters:ch}})()`);
    console.log(label.padEnd(52), JSON.stringify(r));
  };
  // настоящий палец: касание, ведение, отпускание; fling — с инерцией после отпускания
  const gesture = async (dist, speed, fling, label, waitEnd = true) => {
    await ev(`(async () => {
      window.__mom = (window.__mom || 0) + 1; const my = window.__mom;
      const el = document.elementFromPoint(195, 500) || document.body, mk = (y) => new Touch({ identifier: 7, target: el, clientX: 195, clientY: y });
      const fire = (type, y) => el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [mk(y)], changedTouches: [mk(y)], bubbles: true, cancelable: true }));
      const dist = ${dist}, speed = ${speed} / 1000, steps = 8, y0 = dist > 0 ? 650 : 250, dt = Math.abs(dist) / speed / steps;
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      fire('touchstart', y0);
      for (let k = 1; k <= steps; k++) { await w(dt); window.scrollBy(0, dist / steps); fire('touchmove', y0 - dist * k / steps); }
      if (!${fling}) { await w(150); }
      fire('touchend', y0 - dist);
      if (${fling}) { let v = Math.sign(dist) * speed, t = performance.now();
        (async () => { while (Math.abs(v) > 0.02 && window.__mom === my) { await w(16); const n = performance.now(), d = n - t; t = n; window.scrollBy(0, v * d); v *= Math.pow(0.998, d); } })(); }
    })()`);
    await sleep(waitEnd ? 4200 : 350);
    if (label) await st(label);
  };
  // «немой» свайп: касание съедено — только новый разгон прокрутки
  const silent = async (speed, label, waitEnd = true) => {
    await ev(`(() => { window.__mom = (window.__mom || 0) + 1; const my = window.__mom; const w = (ms) => new Promise((r) => setTimeout(r, ms));
      let v = ${speed} / 1000, t = performance.now();
      (async () => { while (Math.abs(v) > 0.02 && window.__mom === my) { await w(16); const n = performance.now(), d = n - t; t = n; window.scrollBy(0, v * d); v *= Math.pow(0.998, d); } })(); })()`);
    await sleep(waitEnd ? 4200 : 350);
    if (label) await st(label);
  };
  await st('старт');
  await gesture(260, 2600, true, 'резкий свайп 1', false);
  await silent(2600, 'свайп 2 во время инерции, касание съедено', false);
  await silent(2600, '', false);
  await sleep(4000); await st('свайп 3 тоже съеден — итог');
  for (let i = 4; i <= 5; i++) await gesture(260, 2600, true, `резкий свайп ${i}`);
  await gesture(220, 250, false, 'медленно вёл пальцем');
  for (let i = 1; i <= 6; i++) await silent(3000, '', false);
  await sleep(4500); await st('6 съеденных свайпов подряд');
  await gesture(-300, 3000, true, 'резкий свайп назад');
  await sleep(1500);
  console.log('выравнивание прокрутки', JSON.stringify(await ev('(() => { const s = window.__phonk.state(); return { y: Math.round(scrollY), cur: +s.cur.toFixed(3), hold: window.__phonk.hold && window.__phonk.hold() }; })()')));
} catch (e) { console.error('ошибка', e.message); }
finally { try { ws.close(); } catch (e) {} chrome.kill('SIGKILL'); await sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch (e) {} }
