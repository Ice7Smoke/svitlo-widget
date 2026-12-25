// Збирає графіки відключень для всіх регіонів і записує компактні JSON-файли
// для сайту та віджетів.
//
// Джерело: відкритий фід github.com/lapin7771n/battery-eta-outages (MIT),
// гілка outage-feed — його оновлюють кожні 10 хв з сайтів обленерго.
//
// Запуск:  node scripts/fetch.mjs <папка-виводу>
// Результат:
//   <out>/regions.json        — список регіонів і груп
//   <out>/<regionId>.json     — графік кожної групи на сьогодні й завтра
//
// Якщо регіон не вдалося оновити, старий файл у <out> лишається як є
// (workflow заздалегідь кладе туди попередні дані).

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const OUT = process.argv[2] || 'out/data'
const FEED = process.env.FEED_URL ||
  'https://raw.githubusercontent.com/lapin7771n/battery-eta-outages/outage-feed/'
const TZ = 'Europe/Kyiv'

// id оператора у фіді → [наш короткий id, область, оператор]
// Графік обленерго діє для всієї області: Ковель і Луцьк мають ті самі черги,
// різниться лише черга конкретної адреси. Оператор вказуємо лише там, де
// в одній області їх кілька (Дніпропетровщина: ДТЕК і ЦЕК).
// id лишаються старими, щоб не зламати вже встановлені віджети.
const REGIONS = {
  'dtek-kem': ['kyiv', 'Київ (місто)'],
  'dtek-krem': ['kyiv-region', 'Київська область'],
  'dtek-dnem': ['dnipro', 'Дніпропетровська область', 'ДТЕК'],
  'cek': ['dnipro-cek', 'Дніпропетровська область', 'ЦЕК'],
  'dtek-oem': ['odesa', 'Одеська область'],
  'dtek-dem': ['donetsk', 'Донецька область'],
  'lviv-oe': ['lviv', 'Львівська область'],
  'ternopil-oe': ['ternopil', 'Тернопільська область'],
  'zakarpattia-oe': ['zakarpattia', 'Закарпатська область'],
  'prykarpattia-oe': ['ivano-frankivsk', 'Івано-Франківська область'],
  'chernivtsi-oe': ['chernivtsi', 'Чернівецька область'],
  'rivne-oe': ['rivne', 'Рівненська область'],
  'volyn-oe': ['volyn', 'Волинська область'],
  'khmelnytskyi-oe': ['khmelnytskyi', 'Хмельницька область'],
  'chernihiv-oe': ['chernihiv', 'Чернігівська область'],
  'zhytomyr-oe': ['zhytomyr', 'Житомирська область'],
  'kirovohrad-oe': ['kirovohrad', 'Кіровоградська область'],
  'cherkasy-oe': ['cherkasy', 'Черкаська область'],
  'sumy-oe': ['sumy', 'Сумська область'],
  'poltava-oe': ['poltava', 'Полтавська область'],
  'kharkiv-oe': ['kharkiv', 'Харківська область'],
  'zaporizhzhia-oe': ['zaporizhzhia', 'Запорізька область'],
  'mykolaiv-oe': ['mykolaiv', 'Миколаївська область'],
  'vinnytsia-oe': ['vinnytsia', 'Вінницька область'],
  'kherson-oe': ['kherson', 'Херсонська область'],
}

// Повна назва для списків (Android-віджет показує саме її)
const fullName = (oblast, company) => company ? `${oblast} (${company})` : oblast

// ---------- допоміжне ----------

const kyivDate = (d) => {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
  return f.format(d)
}
const addDay = (date, n = 1) => {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const hm = (min) => {
  const m = Math.max(0, Math.min(1440, Math.round(min)))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Фід інколи на мить відповідає 503/502 або обриває з'єднання.
// Тоді пробуємо ще двічі (через 5 і 15 с), і лише потім здаємося.
async function getJSON(name, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(FEED + name + '?t=' + Date.now(), {
        headers: { 'User-Agent': 'svitlo-widget' },
        signal: AbortSignal.timeout(30_000),
      })
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} для ${name}`)
        // 4xx (крім 429) — не тимчасова помилка, повторювати немає сенсу
        err.retry = res.status >= 500 || res.status === 429
        throw err
      }
      return await res.json()
    } catch (e) {
      const retry = e?.retry !== false
      if (!retry || i >= tries) throw e
      console.warn(`… ${name}: ${e?.message || e}, повтор ${i}/${tries - 1}`)
      await sleep(i === 1 ? 5_000 : 15_000)
    }
  }
}

// Скільки годин тому оновлювались дані, що вже лежать на сайті
function ageHours(iso, now) {
  const t = new Date(iso || NaN)
  return isNaN(t) ? Infinity : (now - t) / 3_600_000
}

// День у форматі YASNO → наш формат
//   { date, status: ScheduleApplies|WaitingForSchedule|EmergencyShutdowns|…,
//     slots: [{ start: хв, end: хв, type: Definite|Possible|NotPlanned }] }
export function convertDay(day) {
  if (!day || typeof day !== 'object') return null
  const date = String(day.date || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const raw = String(day.status || '')

  const intervals = []
  for (const s of day.slots || []) {
    const type = String(s.type || '')
    if (/notplanned/i.test(type)) continue
    const kind = /definite/i.test(type) ? 'off' : 'maybe'
    if (!(s.end > s.start)) continue
    intervals.push({ from: hm(s.start), to: hm(s.end), kind, s: s.start, e: s.end })
  }
  intervals.sort((a, b) => a.s - b.s)
  const merged = []
  for (const it of intervals) {
    const last = merged[merged.length - 1]
    if (last && last.kind === it.kind && it.s <= last.e) {
      if (it.e > last.e) { last.e = it.e; last.to = it.to }
    } else merged.push({ ...it })
  }

  let status
  if (/emergency/i.test(raw)) status = 'emergency'
  else if (/waiting/i.test(raw) || (!raw && !merged.length)) status = 'unknown'
  else status = merged.length ? 'scheduled' : 'no-outages'

  return {
    date,
    status,
    intervals: status === 'scheduled' ? merged.map(({ from, to, kind }) => ({ from, to, kind })) : [],
  }
}

export function convertRegion(feed, dates) {
  const groups = {}
  for (const [queue, v] of Object.entries(feed || {})) {
    if (!v || typeof v !== 'object' || !('today' in v || 'tomorrow' in v)) continue
    const days = [convertDay(v.today), convertDay(v.tomorrow)].filter(Boolean)
    groups[queue] = dates.map((date) =>
      days.find((d) => d.date === date) || { date, status: 'unknown', intervals: [] })
  }
  return groups
}

const sortGroups = (gs) => [...gs].sort((a, b) => a.localeCompare(b, 'uk', { numeric: true }))

// ---------- основне ----------

async function main() {
  await mkdir(OUT, { recursive: true })
  const now = new Date()
  const today = kyivDate(now)
  const dates = [today, addDay(today)]

  let oldIndex = { regions: [] }
  try { oldIndex = JSON.parse(await readFile(path.join(OUT, 'regions.json'), 'utf8')) } catch {}
  const oldById = new Map((oldIndex.regions || []).map((r) => [r.id, r]))

  let index
  try {
    index = await getJSON('index.json')
  } catch (e) {
    // Фід недоступний навіть після повторів. На сайті лишаються попередні дані
    // (їх уже скопійовано в out/data), тож запуск вважаємо помилкою лише тоді,
    // коли дані застаріли більше ніж на 6 годин — щоб лист прийшов тільки
    // про справжню довгу проблему, а не про хвилинний збій.
    const age = ageHours(oldIndex.generatedAt, now)
    console.warn(`✘ Фід недоступний: ${e?.message || e}. Дані на сайті ${age === Infinity ? 'відсутні' : `від ${age.toFixed(1)} год тому`}.`)
    if (age > 6) process.exitCode = 1
    return
  }
  const operators = Object.keys(index).filter((k) => index[k] && typeof index[k] === 'object' && 'ok' in index[k])

  const out = []
  let okCount = 0

  for (const op of operators) {
    const [id, oblast, company = null] = REGIONS[op] || [op, op]
    const name = fullName(oblast, company)
    try {
      const feed = await getJSON(`${op}.json`)
      const groups = convertRegion(feed, dates)
      const list = sortGroups(Object.keys(groups))
      if (!list.length) throw new Error('немає груп')
      // Час беремо з фіду, а не поточний: тоді файли змінюються лише тоді,
      // коли змінилися дані, і сайт не перезбирається зайвий раз.
      const t = new Date(index[op].updatedAt || NaN)
      const stamp = isNaN(t) ? now.toISOString() : t.toISOString()
      await writeFile(path.join(OUT, `${id}.json`), JSON.stringify({
        region: id,
        name,
        oblast,
        company,
        updatedAt: index[op].updatedAt || null,
        fetchedAt: stamp,
        groups,
      }))
      out.push({ id, name, oblast, company, groups: list, ok: index[op].ok !== false, fetchedAt: stamp })
      okCount++
      console.log(`✔ ${op} → ${id}: ${list.length} груп`)
    } catch (e) {
      const old = oldById.get(id)
      if (old) out.push({ ...old, name, oblast, company, ok: false, error: String(e?.message || e).slice(0, 200) })
      console.warn(`✘ ${op}: ${e?.message || e}`)
    }
  }

  out.sort((a, b) => a.name.localeCompare(b.name, 'uk', { numeric: true }))
  await writeFile(path.join(OUT, 'regions.json'),
    JSON.stringify({
      generatedAt: out.map((r) => r.fetchedAt).filter(Boolean).sort().pop() || now.toISOString(),
      today,
      regions: out,
    }))
  console.log(`Готово: ${okCount}/${operators.length} регіонів оновлено`)
  if (okCount === 0 && ageHours(oldIndex.generatedAt, now) > 6) process.exitCode = 1
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  await main()
}
