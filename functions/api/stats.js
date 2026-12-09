// Статистика для админки (pavelbach.com/admin/). Cloudflare Pages Function: GET /api/stats?days=30&lang=ru
// Пароль — переменная ADMIN_KEY в Cloudflare (Pages → Settings → Variables and Secrets, тип Secret). Админка шлёт его в заголовке x-key.
// В коде и в репозитории пароля нет.
import { dayOf, ensure } from './_db.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const same = (a, b) => { // сравнение без подсказки по времени ответа
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export async function onRequestGet({ request, env }) {
  if (!env.STATS || !env.ADMIN_KEY) return json({ error: 'not_configured', db: !!env.STATS, key: !!env.ADMIN_KEY }, 503);
  if (!same(request.headers.get('x-key') || '', env.ADMIN_KEY)) {
    await new Promise((r) => setTimeout(r, 600)); // перебор паролей — медленно
    return json({ error: 'auth' }, 401);
  }
  const url = new URL(request.url);
  const days = Math.min(366, Math.max(1, parseInt(url.searchParams.get('days'), 10) || 30));
  const lang = ['en', 'ru'].includes(url.searchParams.get('lang')) ? url.searchParams.get('lang') : '';
  const from = dayOf(Date.now() - (days - 1) * 864e5);
  const db = env.STATS;
  await ensure(db);
  const L = lang ? ' AND lang = ?' : '';
  const p = (...a) => (lang ? [...a, lang] : a);
  const q = (sql, ...args) => db.prepare(sql).bind(...args);
  const [byDay, leadsDay, msgDay, scenes, clicks, src, country, device, langs, stay, recent] = await db.batch([
    q(`SELECT day, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'view' AND day >= ?${L} GROUP BY day`, ...p(from)),
    q(`SELECT day, COUNT(*) AS n FROM ev WHERE name = 'lead' AND day >= ?${L} GROUP BY day`, ...p(from)),
    q(`SELECT day, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'messenger' AND day >= ?${L} GROUP BY day`, ...p(from)),
    q(`SELECT a, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'scene' AND day >= ?${L} GROUP BY a`, ...p(from)),
    q(`SELECT name, a, COUNT(*) AS n, COUNT(DISTINCT sid) AS u FROM ev WHERE day >= ?${L}
       AND name IN ('messenger', 'video', 'cta', 'menu', 'lang', 'form_start', 'lead', 'lead_error', 'faq', 'geo') GROUP BY name, a ORDER BY n DESC LIMIT 300`, ...p(from)),
    q(`SELECT src AS k, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'view' AND day >= ?${L} GROUP BY src ORDER BY n DESC LIMIT 25`, ...p(from)),
    q(`SELECT country AS k, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'view' AND day >= ?${L} GROUP BY country ORDER BY n DESC LIMIT 25`, ...p(from)),
    q(`SELECT device AS k, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'view' AND day >= ?${L} GROUP BY device ORDER BY n DESC`, ...p(from)),
    q(`SELECT lang AS k, COUNT(DISTINCT sid) AS n FROM ev WHERE name = 'view' AND day >= ?${L} GROUP BY lang ORDER BY n DESC`, ...p(from)),
    q(`SELECT MAX(CAST(b AS INTEGER)) AS s FROM ev WHERE name = 'leave' AND day >= ?${L} GROUP BY sid LIMIT 20000`, ...p(from)),
    q(`SELECT id, ts, sid, name, a, b, lang, country, device, src FROM ev WHERE day >= ?${L} ORDER BY id DESC LIMIT 400`, ...p(from)),
  ]);
  const secs = stay.results.map((r) => r.s).filter((s) => s > 0).sort((a, b) => a - b);
  return json({
    days, from, to: dayOf(Date.now()), lang,
    byDay: byDay.results, leadsDay: leadsDay.results, msgDay: msgDay.results,
    scenes: scenes.results, clicks: clicks.results,
    src: src.results, country: country.results, device: device.results, langs: langs.results,
    stay: { n: secs.length, median: secs.length ? secs[Math.floor(secs.length / 2)] : 0 },
    recent: recent.results,
  });
}
