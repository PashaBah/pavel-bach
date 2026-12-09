// Общее для своей статистики (ev.js — приём событий, stats.js — выдача для админки). Файл с «_» Cloudflare адресом не считает.
// день — по времени Испании, чтобы «сегодня» в админке совпадало с днём Павла
export const dayOf = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

let ready = null;
export function ensure(db) { // таблица создаётся сама при первом обращении — в консоли Cloudflare ничего делать не надо
  if (!ready) {
    ready = db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS ev (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, day TEXT NOT NULL, sid TEXT, name TEXT NOT NULL,
        a TEXT, b TEXT, lang TEXT, country TEXT, device TEXT, src TEXT, camp TEXT)`),
      db.prepare('CREATE INDEX IF NOT EXISTS ev_day ON ev(day)'),
      db.prepare('CREATE INDEX IF NOT EXISTS ev_name_day ON ev(name, day)'),
    ]).catch((e) => { ready = null; throw e; });
  }
  return ready;
}

