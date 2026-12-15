// Проверка «глав с роликом» (js/new/main.js): ролик играет сам, свайп продолжает/доматывает, отзывы — по одному.
// Chrome без окна как телефон; свайп с инерцией — как в tools/flingtest.mjs. Запуск: node tools/autotest.mjs "http://localhost:4173/?dbg=1&stops"
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const url = process.argv[2] || 'http://localhost:4173/?dbg=1&stops';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9700 + Math.floor(Math.random() * 200);
const dir = mkdtempSync(join(tmpdir(), 'at-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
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
  console.log('зоны', JSON.stringify(await ev('window.__phonk.zones().map(z => z.id + " " + z.a.toFixed(2) + "→" + z.b.toFixed(2) + (z.gate ? " (свайпом)" : ""))')));
  const st = async (label) => {
    const r = await ev(`(()=>{const P=window.__phonk, s=P.state(), a=P.auto(); const v=[...document.querySelectorAll('#film video')].find(v=>!v.paused);
      const ch=[...document.querySelectorAll('.chapter')].filter(e=>+getComputedStyle(e).opacity>0.9&&getComputedStyle(e).visibility!=='hidden').map(e=>e.dataset.scene);
      return {cur:+s.cur.toFixed(3), scene: document.documentElement.dataset.scene, auto: a ? a.id + (a.skip?'/перемотка':'') + (a.video?'/играет':'') : null, playing: v ? (v.currentSrc||v.src).split('/').pop().slice(0,24) + '@' + v.currentTime.toFixed(2) : null, text: ch, card: document.querySelector('#deckCount') && document.querySelector('#deckCount').textContent}})()`);
    console.log(label.padEnd(44), JSON.stringify(r));
    return r;
  };
  const gesture = async (dist, speed, label, waitMs = 1500) => {
    await ev(`(async () => {
      window.__mom = (window.__mom || 0) + 1; const my = window.__mom;
      const el = document.elementFromPoint(195, 500) || document.body, mk = (y) => new Touch({ identifier: 7, target: el, clientX: 195, clientY: y });
      const fire = (type, y) => el.dispatchEvent(new TouchEvent(type, { touches: type === 'touchend' ? [] : [mk(y)], changedTouches: [mk(y)], bubbles: true, cancelable: true }));
      const dist = ${dist}, speed = ${speed} / 1000, steps = 8, y0 = dist > 0 ? 650 : 250, dt = Math.abs(dist) / speed / steps;
      const w = (ms) => new Promise((r) => setTimeout(r, ms));
      fire('touchstart', y0);
      for (let k = 1; k <= steps; k++) { await w(dt); window.scrollBy(0, dist / steps); fire('touchmove', y0 - dist * k / steps); }
      fire('touchend', y0 - dist);
      let v = Math.sign(dist) * speed, t = performance.now();
      (async () => { while (Math.abs(v) > 0.02 && window.__mom === my) { await w(16); const n = performance.now(), d = n - t; t = n; window.scrollBy(0, v * d); v *= Math.pow(0.998, d); } })();
    })()`);
    await sleep(waitMs);
    if (label) return st(label);
  };
  // к началу Close-up: прокрутка туда и тишина
  await ev(`(() => { const z = window.__phonk.zones().find(z => z.id === 'card'), SH = window.__phonk.state().SH; window.scrollTo(0, Math.round((z.a - 0.3) * SH)); })()`);
  await sleep(1500);
  await gesture(260, 2600, 'свайп к Close-up', 1200);
  await st('через 1,2 с');
  await sleep(2000); await st('ещё через 2 с (ролик должен идти)');
  await sleep(6000); const a = await st('через 6 с: должен стоять на перевороте');
  await sleep(1500); await st('стоит? (тот же cur)');
  await gesture(260, 2600, 'свайп: дым и король', 1500);
  await sleep(2500); await st('король в руке, стоп');
  await gesture(260, 2600, 'свайп: влёт в глаз → сцена', 2500);
  await sleep(3000); await st('сцена играет');
  await gesture(260, 2600, 'свайп во время сцены: домотать', 1500);
  await sleep(1000); await st('конец сцены, стоп');
  await gesture(260, 2600, 'свайп: инкогнито', 2500);
  await sleep(4000); await st('инкогнито доиграло');
  await gesture(260, 2600, 'свайп: видео', 2500);
  await sleep(4000); await st('видео, камера у телевизоров');
  // к отзывам
  await ev(`(() => { const s = window.__phonk.stops(), SH = window.__phonk.state().SH, z = window.__phonk.zones().find(z => z.id === 'wine'); const rs = s.find(v => v > z.a - 3.9); window.scrollTo(0, Math.round((z.a - 4.4) * SH)); })()`);
  await sleep(2500); await st('перед отзывами (на карте)');
  for (let i = 1; i <= 10; i++) await gesture(260, 2600, `отзывы, свайп ${i}`, 2600);
  await sleep(2500); await st('бокал играет?');
  // касание посреди ролика: пауза, потом сам играет дальше
  await ev(`(() => { const el = document.elementFromPoint(195, 300) || document.body, mk = () => new Touch({ identifier: 9, target: el, clientX: 195, clientY: 300 }); el.dispatchEvent(new TouchEvent('touchstart', { touches: [mk()], changedTouches: [mk()], bubbles: true })); setTimeout(() => el.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [mk()], bubbles: true })), 150); })()`);
  await sleep(200); await st('касание: пауза');
  await sleep(1200); await st('отпустил: играет дальше');
  await sleep(6000); await st('финал: бокал доиграл, заявка');
  await gesture(-300, 3000, 'свайп назад', 3000);
} catch (e) { console.error('ошибка', e.message); }
finally { try { ws.close(); } catch (e) {} chrome.kill('SIGKILL'); await sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch (e) {} console.log('готово'); }
