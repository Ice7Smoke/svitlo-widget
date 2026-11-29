// Збирає графіки відключень для всіх регіонів через бібліотеку ua-outages
// і записує компактні JSON-файли для сайту та віджетів.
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
const TZ = 'Europe/Kyiv'
const REGION_TIMEOUT_MS = 60_000

const { OutageClient } = await import('ua-outages')
const client = new OutageClient()

// Назви регіонів для вибору — обласні центри в називному відмінку.
// Графік при цьому діє для всієї області.
const DISPLAY_NAMES = {
  'kyiv': 'Київ',
  'kyiv-region': 'Київ (область)',
  'dnipro': 'Дніпро',
  'dnipro-cek': 'Дніпро (ЦЕК)',
  'odesa': 'Одеса',
  'donetsk': 'Донеччина',
  'lviv': 'Львів',
  'ternopil': 'Тернопіль',
  'zakarpattia': 'Ужгород',
  'ivano-frankivsk': 'Івано-Франківськ',
  'chernivtsi': 'Чернівці',
  'rivne': 'Рівне',
  'volyn': 'Луцьк',
  'khmelnytskyi': 'Хмельницький',
  'chernihiv': 'Чернігів',
  'zhytomyr': 'Житомир',
  'kirovohrad': 'Кропивницький',
  'cherkasy': 'Черкаси',
  'sumy': 'Суми',
  'poltava': 'Полтава',
  'kharkiv': 'Харків',
  'zaporizhzhia': 'Запоріжжя',
  'mykolaiv': 'Миколаїв',
  'vinnytsia': 'Вінниця',
  'kherson': 'Херсон',
}

// ---------- допоміжне ----------

const kyivParts = (d) => {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  })
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

// "2026-11-05T19:30:00+02:00" -> {date:'2026-11-05', time:'19:30'} у київському часі
export function toKyiv(ts) {
  if (typeof ts === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(ts)) {
    // Бібліотека віддає київський час з явним зсувом — беремо як є,
    // але якщо зсув не київський (наприклад Z), перераховуємо.
    const m = ts.match(/([+-]\d{2}:\d{2}|Z)$/)
    if (m && (m[1] === '+02:00' || m[1] === '+03:00')) {
      return { date: ts.slice(0, 10), time: ts.slice(11, 16) }
    }
  }
  return kyivParts(new Date(ts))
}

const addDay = (date, n = 1) => {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const minutes = (t) => (t === '24:00' ? 1440 : +t.slice(0, 2) * 60 + +t.slice(3, 5))

// Розбиває інтервали (можуть переходити через північ) по днях.
// Повертає Map<date, [{from:'HH:MM', to:'HH:MM', kind}]>
export function splitByDay(intervals) {
  const byDay = new Map()
  const push = (date, from, to, kind) => {
    if (minutes(to) <= minutes(from)) return
    if (!byDay.has(date)) byDay.set(date, [])
    byDay.get(date).push({ from, to, kind })
  }
  for (const it of intervals || []) {
    const a = toKyiv(it.from)
    const b = toKyiv(it.to)
    const kind = it.kind === 'maybe' ? 'maybe' : 'off'
    let date = a.date
    let from = a.time
    // поки кінець не в цьому ж дні — ріжемо до 24:00
    let guard = 0
    while (date < b.date && guard++ < 7) {
      push(date, from, '24:00', kind)
      date = addDay(date)
      from = '00:00'
    }
    push(date, from, b.time, kind)
  }
  // Сортуємо й зливаємо дублікати/перекриття одного типу
  // (інтервал через північ може прийти і в сьогоднішньому, і в завтрашньому дні).
  for (const [date, list] of byDay) {
    list.sort((x, y) => minutes(x.from) - minutes(y.from) || (x.kind === 'off' ? -1 : 1))
    const merged = []
    for (const it of list) {
      const last = merged[merged.length - 1]
      if (last && last.kind === it.kind && minutes(it.from) <= minutes(last.to)) {
        if (minutes(it.to) > minutes(last.to)) last.to = it.to
      } else {
        merged.push({ ...it })
      }
    }
    byDay.set(date, merged)
  }
  return byDay
}

export function normalizeGroupSchedule(sched, wantedDates) {
  const days = Array.isArray(sched) ? sched : sched?.days || []
  const statusByDate = new Map()
  const allIntervals = []
  for (const d of days) {
    if (d?.date) statusByDate.set(d.date, d.status || 'unknown')
    for (const it of d?.intervals || []) allIntervals.push(it)
  }
  const split = splitByDay(allIntervals)
  return wantedDates.map((date) => {
    let status = statusByDate.get(date) || 'unknown'
    const intervals = split.get(date) || []
    if (status === 'scheduled' && intervals.length === 0) status = 'no-outages'
    return { date, status, intervals: status === 'unknown' ? [] : intervals }
  })
}

const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])

const sortGroups = (gs) =>
  [...gs].sort((a, b) => a.localeCompare(b, 'uk', { numeric: true }))

// ---------- основне ----------

async function main() {
  await mkdir(OUT, { recursive: true })
  const now = new Date()
  const today = kyivParts(now).date
  const dates = [today, addDay(today)]

  let oldIndex = { regions: [] }
  try { oldIndex = JSON.parse(await readFile(path.join(OUT, 'regions.json'), 'utf8')) } catch {}
  const oldById = new Map((oldIndex.regions || []).map((r) => [r.id, r]))

  const regions = (await client.regions())
    .filter((r) => !String(r.id).startsWith('uz-')) // гілки Укрзалізниці не потрібні

  const index = []
  let okCount = 0

  for (const r of regions) {
    const name = DISPLAY_NAMES[r.id] || r.name || r.id
    try {
      const res = await withTimeout(client.getSchedules(r.id), REGION_TIMEOUT_MS)
      const schedules = res?.schedules || {}
      const groups = sortGroups(res?.groups?.length ? res.groups : Object.keys(schedules))
      const out = {}
      for (const g of groups) {
        const s = schedules[g]
        out[g] = normalizeGroupSchedule(s, dates)
      }
      const file = {
        region: r.id,
        name,
        operator: r.operator || null,
        updatedAt: res?.updatedAt || null,
        fetchedAt: now.toISOString(),
        groups: out,
      }
      await writeFile(path.join(OUT, `${r.id}.json`), JSON.stringify(file))
      index.push({ id: r.id, name, groups, ok: true, fetchedAt: now.toISOString() })
      okCount++
      console.log(`✔ ${r.id}: ${groups.length} груп`)
    } catch (e) {
      const old = oldById.get(r.id)
      index.push({
        id: r.id,
        name,
        groups: old?.groups || [],
        ok: false,
        fetchedAt: old?.fetchedAt || null,
        error: String(e?.message || e).slice(0, 200),
      })
      console.warn(`✘ ${r.id}: ${e?.message || e}`)
    }
  }

  index.sort((a, b) => a.name.localeCompare(b.name, 'uk'))
  await writeFile(
    path.join(OUT, 'regions.json'),
    JSON.stringify({ generatedAt: now.toISOString(), today, regions: index }),
  )
  console.log(`Готово: ${okCount}/${regions.length} регіонів оновлено`)
  if (okCount === 0) process.exitCode = 1
}

if (process.argv[1] && import.meta.url.endsWith(path.basename(process.argv[1]))) {
  await main()
}
