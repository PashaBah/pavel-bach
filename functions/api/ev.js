// Своя статистика сайта (09.12.2026, Павел: «где статистика, кто что нажимает?»). Cloudflare Pages Function: POST /api/ev.
// Сайт (js/new/site.js → stat()) пачками присылает события посещения: заход, до какой сцены долистали, нажатия, заявка, сколько пробыл.
// Хранится в базе Cloudflare D1 — привязка STATS (Pages → Settings → Bindings → D1 database → имя переменной STATS).
// Почему не KV, где лежат заявки: у бесплатного KV ~1000 записей в день, статистика съела бы лимит, и перестали бы сохраняться заявки.
// У D1 бесплатно 100 000 записей в день и 5 ГБ.
// Без личных данных: IP не записывается, номер посещения — случайный и живёт только в памяти открытой страницы (не cookie, не хранилище).
// Страна — из Cloudflare (request.cf.country), устройство — телефон / планшет / компьютер по User-Agent.
// Пока база не привязана — отвечает 204 и ничего не пишет (сайт от этого не ломается).

import { dayOf, ensure } from './_db.js';

const NAMES = new Set(['view', 'scene', 'leave', 'messenger', 'video', 'cta', 'menu', 'lang', 'form_start', 'lead', 'lead_error', 'faq', 'geo']);
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|pagespeed|monitor|curl|wget|python|axios|node-fetch/i;
const clip = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const none = (status = 204) => new Response(null, { status, headers: { 'cache-control': 'no-store' } });
const deviceOf = (ua) => (/iPad|Tablet|Nexus 7|SM-T|Kindle|Silk/i.test(ua) ? 'tablet' : /Mobi|Android|iPhone|iPod/i.test(ua) ? 'phone' : 'desktop');

export async function onRequestPost({ request, env }) {
  if (!env.STATS) return none();
  const url = new URL(request.url), origin = request.headers.get('origin');
  try { if (origin && new URL(origin).host !== url.host) return none(403); } catch (e) { return none(403); } // только со своего сайта
  const ua = request.headers.get('user-agent') || '';
  if (!ua || BOT.test(ua)) return none();
  if (Number(request.headers.get('content-length') || 0) > 16000) return none(413);
  let body;
  try { body = JSON.parse(await request.text()); } catch (e) { return none(400); }
  const list = Array.isArray(body && body.e) ? body.e.slice(0, 60) : [];
  if (!list.length) return none();
  const now = Date.now(), day = dayOf(now);
  const sid = clip(body.s, 24).replace(/[^a-z0-9]/gi, '');
  const lang = body.l === 'ru' ? 'ru' : 'en';
  const country = clip((request.cf && request.cf.country) || request.headers.get('CF-IPCountry') || '', 2).toUpperCase();
  const device = deviceOf(ua), src = clip(body.src, 40).toLowerCase(), camp = clip(body.c, 80);
  const db = env.STATS;
  const ins = db.prepare('INSERT INTO ev (ts, day, sid, name, a, b, lang, country, device, src, camp) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const rows = [];
  for (const it of list) {
    if (!Array.isArray(it) || !NAMES.has(it[0])) continue;
    rows.push(ins.bind(now, day, sid, it[0], clip(it[1], 120), clip(it[2], 60), lang, country, device, src, camp));
  }
  if (!rows.length) return none();
  if (Math.random() < 0.01) rows.push(db.prepare('DELETE FROM ev WHERE day < ?').bind(dayOf(now - 730 * 864e5))); // храним 24 месяца (как в политике)
  try { await ensure(db); await db.batch(rows); } catch (e) { return none(500); }
  return none();
}
