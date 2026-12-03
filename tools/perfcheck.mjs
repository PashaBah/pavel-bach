// Замер скорости сайта «как у посетителя с телефона» (03.12.2026: люди снова жалуются, что сайт тормозит).
// Запускает Chrome без окна, включает телефон (390×844, DPR 3), замедление процессора и сети, открывает страницу и:
//   1) пишет, сколько скачано за 3 / 10 / 25 с и какие файлы самые тяжёлые; первый экран (LCP);
//   2) если SCROLL=секунды — плавно листает весь фильм за это время и считает кадры: средний fps, доля кадров дольше 50 мс,
//      сколько секунд сцена стояла на экране без скачанного ролика (по ?dbg=1 → __phonk, если есть).
// Запуск: node tools/perfcheck.mjs <адрес> [NET=4g|slow|fast] [CPU=4] [SCROLL=60] [DESK=1] [TOP=15]
// Без внешних библиотек: Chrome DevTools Protocol через встроенный в Node WebSocket.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = process.argv[2] || 'https://pavelbach.com/';
const E = process.env;
const NET = { slow: [1.6e6, 150], '4g': [9e6, 60], fast: [40e6, 20], none: null }[E.NET || '4g'];
const CPU = Number(E.CPU || (E.DESK ? 1 : 4));
const SCROLL = Number(E.SCROLL || 0);
const TOP = Number(E.TOP || 15);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9300 + Math.floor(Math.random() * 500);
const dir = mkdtempSync(join(E.TMPDIR || tmpdir(), 'perf-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0; const wait = new Map(), handlers = [];
async function connect() {
  for (let i = 0; i < 150; i++) {
    try { const l = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const p = l.find((t) => t.type === 'page'); if (p) return p.webSocketDebuggerUrl; } catch (e) { /* ещё стартует */ }
    await sleep(200);
  }
  throw new Error('Chrome не запустился');
}
const send = (method, params = {}) => new Promise((ok, no) => { const i = ++id; wait.set(i, [ok, no]); ws.send(JSON.stringify({ id: i, method, params })); });
const on = (fn) => handlers.push(fn);
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.value;

try {
  ws = new WebSocket(await connect());
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.id && wait.has(d.id)) { const [ok, no] = wait.get(d.id); wait.delete(d.id); d.error ? no(new Error(d.error.message)) : ok(d.result); }
    else if (d.method) handlers.forEach((h) => h(d));
  });
  await send('Network.enable'); await send('Page.enable'); await send('Runtime.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  if (!E.DESK) {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  } else {
    await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  }
  if (CPU > 1) await send('Emulation.setCPUThrottlingRate', { rate: CPU });
  if (NET) await send('Network.emulateNetworkConditions', { offline: false, downloadThroughput: NET[0] / 8, uploadThroughput: 750e3 / 8, latency: NET[1] });
  // LCP и длинные задачи — до загрузки страницы
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__lcp=0;window.__long=0;window.__longN=0;
    window.__lcpEl='';window.__lcpAll=[];new PerformanceObserver(l=>{for(const e of l.getEntries()){window.__lcp=e.startTime;window.__lcpAll.push([Math.round(e.startTime),e.size,e.element?e.element.tagName+'.'+String(e.element.className).slice(0,30):'',String(e.url||'').split('/').pop().slice(0,40)]);const el=e.element;window.__lcpEl=el?(el.tagName+'.'+String(el.className).slice(0,40)+' '+(e.url||'').replace(/^https?:\\/\\/[^/]+/,'').slice(0,70)):e.url}}).observe({type:'largest-contentful-paint',buffered:true});
    window.__loaf=[];try{new PerformanceObserver(l=>{for(const e of l.getEntries()){if(e.duration>250) window.__loaf.push({t:Math.round(e.startTime),d:Math.round(e.duration),y:Math.round(scrollY),block:Math.round(e.blockingDuration||0),style:Math.round(e.styleAndLayoutStart?e.startTime+e.duration-e.styleAndLayoutStart:0),scripts:(e.scripts||[]).filter(s=>s.duration>30).map(s=>({d:Math.round(s.duration),inv:String(s.invoker||'').slice(0,60),fn:s.sourceFunctionName,src:String(s.sourceURL||'').replace(/^https?:\\/\\/[^/]+/,'').slice(0,40),pos:s.sourceCharPosition,lay:Math.round(s.forcedStyleAndLayoutDuration||0)}))})}}).observe({type:'long-animation-frame',buffered:true})}catch(e){}
    new PerformanceObserver(l=>{for(const e of l.getEntries()){window.__long+=e.duration;window.__longN++}}).observe({type:'longtask',buffered:true});` });
  const req = new Map(); let t0 = 0;
  on((d) => {
    const p = d.params;
    if (d.method === 'Network.requestWillBeSent') req.set(p.requestId, { url: p.request.url, t: p.timestamp, type: p.type, bytes: 0 });
    if (d.method === 'Network.responseReceived' && req.has(p.requestId)) req.get(p.requestId).type = p.type;
    if (d.method === 'Network.loadingFinished' && req.has(p.requestId)) { const r = req.get(p.requestId); r.bytes = p.encodedDataLength; r.end = p.timestamp; }
  });
  const start = Date.now();
  t0 = (await send('Runtime.evaluate', { expression: '0' })) && null;
  await send('Page.navigate', { url });
  const first = () => Math.min(...[...req.values()].map((r) => r.t));
  const byTime = (s) => { const f = first(); return [...req.values()].filter((r) => r.end && r.end - f <= s).reduce((a, r) => a + r.bytes, 0); };
  await sleep(3000); const b3 = byTime(3);
  await sleep(7000); const b10 = byTime(10);
  const lcp = await evaluate('window.__lcp');
  let scrollRes = null;
  if (SCROLL) {
    // листаем весь фильм за SCROLL секунд, как человек: ровно, по кадрам
    scrollRes = await evaluate(`new Promise(done=>{
      const H=document.documentElement.scrollHeight-innerHeight, T=${SCROLL}*1000, t0=performance.now(); let last=t0, frames=[], miss=0, missT=0;
      const st=()=>window.__phonk&&window.__phonk.state?window.__phonk.state():null;
      function step(now){ frames.push(now-last); last=now; const q=Math.min(1,(now-t0)/T); window.scrollTo(0,H*q);
        const s=st(); if(s&&s.missing){ miss++; }
        if(q<1) requestAnimationFrame(step); else done({frames:frames.length, H});
        window.__frames=frames; }
      requestAnimationFrame(step); })`);
    const fr = await evaluate('window.__frames');
    const ok = fr.slice(1);
    const dur = ok.reduce((a, b) => a + b, 0) / 1000;
    scrollRes.fps = +(ok.length / dur).toFixed(1);
    scrollRes.slow50 = +(100 * ok.filter((x) => x > 50).length / ok.length).toFixed(1);
    scrollRes.slow100 = +(100 * ok.filter((x) => x > 100).length / ok.length).toFixed(1);
    scrollRes.worst = Math.round(Math.max(...ok));
  } else if (E.SEG) {
    // по сценам: каждая сцена листается за SEG секунд; для каждой — кадры и время Chrome на код, стили и раскладку
    await send('Performance.enable');
    const scenes = await evaluate(`(()=>{const H=document.documentElement.scrollHeight-innerHeight, SH=innerHeight; return window.__phonk ? window.__phonk.shots.map(s=>[s.id, Math.max(0,s.from*SH/H), Math.min(1,(isFinite(s.to)?s.to:1e9)*SH/H)]) : [...Array(12)].map((_,i)=>['часть '+(i+1), i/12, (i+1)/12])})()`);
    await evaluate(`window.__run=(a,b,ms)=>new Promise(done=>{const H=document.documentElement.scrollHeight-innerHeight,t0=performance.now();let last=t0;const fr=[];function st(now){fr.push(now-last);last=now;const q=Math.min(1,(now-t0)/ms);scrollTo(0,H*(a+(b-a)*q));if(q<1)requestAnimationFrame(st);else done(fr.slice(1))}requestAnimationFrame(st)})`);
    const M = async () => Object.fromEntries((await send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    console.log(`\nсцена        кадр/с  >50мс  код,мс  стили,мс  раскладка,мс  (за ${E.SEG} с листания)`);
    // TRACE=1: трассировка Chrome — сколько элементов пересчитывается за кадр (UpdateLayoutTree.elementCount)
    let trace = [];
    if (E.TRACE) on((d) => { if (d.method === 'Tracing.dataCollected') trace.push(...d.params.value); });
    for (const [name, a, b] of scenes) {
      if (b <= a) continue;
      if (E.TRACE) { trace = []; await send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' }); }
      const m0 = await M(); const fr = await evaluate(`window.__run(${a},${b},${Number(E.SEG) * 1000})`); const m1 = await M();
      if (E.TRACE) {
        const done = new Promise((r) => on((d) => { if (d.method === 'Tracing.tracingComplete') r(); }));
        await send('Tracing.end'); await done;
        const ult = trace.filter((e) => e.name === 'UpdateLayoutTree' && e.ph === 'X');
        const els = ult.map((e) => (e.args && e.args.elementCount) || 0);
        const big = ult.filter((e) => e.args && e.args.elementCount > 200).length;
        const paint = trace.filter((e) => e.name === 'Paint' && e.ph === 'X').reduce((x, e) => x + e.dur, 0) / 1000;
        const raster = trace.filter((e) => /RasterTask|Rasterize/.test(e.name) && e.ph === 'X').reduce((x, e) => x + e.dur, 0) / 1000;
        const decode = trace.filter((e) => /Decode Image|ImageDecodeTask/.test(e.name) && e.ph === 'X').reduce((x, e) => x + e.dur, 0) / 1000;
        console.log(`   пересчётов стилей ${ult.length}, элементов за раз в среднем ${Math.round(els.reduce((x, y) => x + y, 0) / Math.max(1, els.length))}, раз со >200 элементами: ${big}; отрисовка ${Math.round(paint)} мс, растр ${Math.round(raster)} мс, декод картинок ${Math.round(decode)} мс`);
      }
      const d = (k) => Math.round((m1[k] - m0[k]) * 1000);
      const dur = fr.reduce((x, y) => x + y, 0) / 1000;
      console.log(`${String(name).padEnd(12)} ${(fr.length / dur).toFixed(1).padStart(6)} ${(100 * fr.filter((x) => x > 50).length / fr.length).toFixed(0).padStart(5)}% ${String(d('ScriptDuration')).padStart(7)} ${String(d('RecalcStyleDuration')).padStart(9)} ${String(d('LayoutDuration')).padStart(13)}`);
    }
  } else {
    await sleep(15000);
  }
  const b25 = byTime(SCROLL ? 10 + SCROLL : 25);
  if (E.SEG) { /* в режиме сцен итог по загрузке не нужен */ }
  const long = await evaluate('[window.__long, window.__longN]');
  const all = [...req.values()].filter((r) => r.end);
  const total = all.reduce((a, r) => a + r.bytes, 0);
  const kb = (b) => `${(b / 1024).toFixed(0)} КБ`;
  console.log(`\n${url}  сеть ${E.NET || '4g'}, процессор ×${CPU}, ${E.DESK ? 'компьютер' : 'телефон'}`);
  console.log(`элемент первого экрана: ${await evaluate('window.__lcpEl')}`);
  if (E.LCPALL) console.log('кандидаты:', JSON.stringify(await evaluate('window.__lcpAll')));
  console.log(`первый экран (LCP): ${(lcp / 1000).toFixed(2)} с; длинные задачи: ${long[1]} шт., ${(long[0] / 1000).toFixed(1)} с`);
  console.log(`скачано: за 3 с ${kb(b3)}, за 10 с ${kb(b10)}, за ${SCROLL ? 10 + SCROLL : 25} с ${kb(b25)}; всего ${kb(total)} в ${all.length} запросах`);
  if (scrollRes) { const H = scrollRes.H; const lo = (await evaluate('window.__loaf')) || []; lo.sort((a, b) => b.d - a.d).slice(0, Number(E.LOAF || 8)).forEach((x) => console.log(`  кадр ${x.d} мс на ${(100 * x.y / H).toFixed(1)} % фильма (стили/раскладка ${x.style} мс): ${x.scripts.map((s) => `${s.inv || s.fn} ${s.d} мс${s.lay ? ` (раскладка ${s.lay})` : ''} ${s.src}:${s.pos}`).join('; ')}`)); }
  if (scrollRes) console.log(`прокрутка всего фильма за ${SCROLL} с: ${scrollRes.fps} кадров/с, кадров дольше 50 мс — ${scrollRes.slow50} %, дольше 100 мс — ${scrollRes.slow100} %, худший кадр ${scrollRes.worst} мс`);
  const byType = {}; all.forEach((r) => { const k = r.type || 'Other'; byType[k] = (byType[k] || 0) + r.bytes; });
  console.log('по типам:', Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${kb(v)}`).join(', '));
  const f = first();
  console.log(`самые тяжёлые (${TOP}):`);
  all.sort((a, b) => b.bytes - a.bytes).slice(0, TOP).forEach((r) => console.log(`  ${kb(r.bytes).padStart(8)}  ${(r.end - f).toFixed(1).padStart(5)} с  ${r.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 110)}`));
  if (E.LIST) { console.log('все запросы по времени:'); all.sort((a, b) => a.t - b.t).forEach((r) => console.log(`  ${(r.t - f).toFixed(2).padStart(6)} → ${(r.end - f).toFixed(2).padStart(6)}  ${kb(r.bytes).padStart(8)}  ${r.url.replace(/^https?:\/\/[^/]+/, '').slice(0, 100)}`)); }
} catch (e) {
  console.error('ошибка:', e.message);
} finally {
  try { ws && ws.close(); } catch (e) { /* уже закрыт */ }
  chrome.kill('SIGKILL');
  await sleep(300);
  try { rmSync(dir, { recursive: true, force: true }); } catch (e) { /* временная папка */ }
}
