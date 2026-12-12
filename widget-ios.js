// Variables used by Scriptable.
// icon-color: yellow; icon-glyph: bolt;

// ─────────────────────────────────────────────
//  Світло — віджет графіка відключень для iPhone
//  Працює в безкоштовній програмі Scriptable.
//
//  Налаштування: три рядки нижче (сайт підставляє їх сам).
//  Або в полі Parameter віджета напишіть, наприклад:  lviv 6.1
// ─────────────────────────────────────────────
const REGION = "lviv"
const GROUP = "6.1"
const DATA_URL = "https://USERNAME.github.io/svitlo-widget/data/"

const TZ = "Europe/Kyiv"
const C = {
  on: new Color("#FFC531"),
  off: new Color("#2C2F38"),
  maybe: new Color("#9C8A5C"),
  now: new Color("#E5482B"),
  tick: new Color("#8E8E93"),
  unknown: new Color("#8E8E93", 0.35),
  bg: Color.dynamic(new Color("#FFFFFF"), new Color("#1C1C1E")),
  ink: Color.dynamic(new Color("#17181C"), new Color("#F3F2EE")),
  muted: Color.dynamic(new Color("#6B6D75"), new Color("#9A9CA5")),
}

// ---------- параметри ----------
let region = REGION
let group = GROUP
const param = (args.widgetParameter || "").trim()
if (param) {
  const p = param.split(/[\s,;|]+/)
  if (p.length >= 2) { region = p[0]; group = p[1] } else { group = p[0] }
}

// ---------- час у Києві ----------
function kyivNow() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date())
  const p = {}
  for (const x of parts) p[x.type] = x.value
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, hm: `${p.hour}:${p.minute}` }
}
const toMin = (t) => (t === "24:00" ? 1440 : +t.slice(0, 2) * 60 + +t.slice(3, 5))
const addDay = (date) => {
  const d = new Date(date + "T12:00:00Z")
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

// Короткий опис дня: «12:00–15:30», «без відключень», «аварійні»
function dayText(day) {
  if (!day || day.status === "unknown") return "графіка ще немає"
  if (day.status === "emergency") return "аварійні відключення"
  if (day.status === "no-outages" || !(day.intervals || []).length) return "без відключень"
  return day.intervals.map((i) => `${i.from}–${i.to}${i.kind === "maybe" ? "?" : ""}`).join(", ")
}

// ---------- дані з кешем ----------
async function loadRegion() {
  const fm = FileManager.local()
  const file = fm.joinPath(fm.cacheDirectory(), `svitlo-${region}.json`)
  try {
    const req = new Request(`${DATA_URL}${region}.json?t=${Math.floor(Date.now() / 60000)}`)
    req.timeoutInterval = 15
    const data = await req.loadJSON()
    if (!data || !data.groups) throw new Error("bad data")
    fm.writeString(file, JSON.stringify(data))
    return { data, offline: false }
  } catch (e) {
    if (fm.fileExists(file)) return { data: JSON.parse(fm.readString(file)), offline: true }
    return { data: null, offline: true }
  }
}

function stateNow(day, nowMin) {
  if (!day || day.status === "unknown") return { kind: "unknown", text: "Графіка ще немає" }
  if (day.status === "emergency") return { kind: "off", text: "Аварійні відключення" }
  const list = day.intervals || []
  const cur = list.find((i) => toMin(i.from) <= nowMin && nowMin < toMin(i.to))
  if (cur) {
    const until = cur.to === "24:00" ? "24:00" : cur.to
    return cur.kind === "maybe"
      ? { kind: "maybe", text: `Можливо немає до ${until}` }
      : { kind: "off", text: `Немає до ${until}` }
  }
  const next = list.find((i) => toMin(i.from) > nowMin)
  return next ? { kind: "on", text: `Є до ${next.from}` } : { kind: "on", text: "Світло є" }
}

// ---------- малюємо смугу графіка ----------
function drawBar(day, nowMin, width) {
  const H = 44, barH = 28, r = 7
  const ctx = new DrawContext()
  ctx.size = new Size(width, H)
  ctx.opaque = false
  ctx.respectScreenScale = true

  const xOf = (m) => (m / 1440) * width

  function fillSeg(x0, x1, color) {
    ctx.setFillColor(color)
    const L = x0 <= 0.5, R = x1 >= width - 0.5
    if (!L && !R) { ctx.fillRect(new Rect(x0, 0, x1 - x0, barH)); return }
    const p = new Path()
    p.addRoundedRect(new Rect(x0, 0, x1 - x0, barH), r, r)
    ctx.addPath(p)
    ctx.fillPath()
    const a = L ? x0 + r : x0, b = R ? x1 - r : x1
    if (b > a) ctx.fillRect(new Rect(a, 0, b - a, barH))
  }

  if (!day || day.status === "unknown") {
    fillSeg(0, width, C.unknown)
  } else if (day.status === "emergency") {
    fillSeg(0, width, C.off)
  } else {
    fillSeg(0, width, C.on)
    for (const i of day.intervals || []) {
      fillSeg(xOf(toMin(i.from)), xOf(toMin(i.to)), i.kind === "maybe" ? C.maybe : C.off)
    }
    // тонкі розділювачі кожні 6 годин
    ctx.setFillColor(new Color("#000000", 0.18))
    for (const h of [6, 12, 18]) ctx.fillRect(new Rect(xOf(h * 60) - 0.5, 0, 1, barH))
  }

  // поточний час
  ctx.setFillColor(C.now)
  ctx.fillRect(new Rect(Math.min(Math.max(xOf(nowMin) - 1.5, 0), width - 3), -2, 3, barH + 4))

  // підписи годин
  ctx.setFont(Font.mediumSystemFont(10))
  ctx.setTextColor(C.tick)
  const labels = width > 200 ? [0, 6, 12, 18, 24] : [0, 12, 24]
  for (const h of labels) {
    const t = String(h).padStart(2, "0")
    const w = 18
    let x = xOf(h * 60) - w / 2
    ctx.setTextAlignedCenter()
    if (h === 0) { x = 0; ctx.setTextAlignedLeft() }
    if (h === 24) { x = width - w; ctx.setTextAlignedRight() }
    ctx.drawTextInRect(t, new Rect(x, barH + 3, w, 13))
  }
  return ctx.getImage()
}

// Тонка смуга на завтра: без підписів і без риски «зараз»
function drawMini(day, width) {
  const H = 10, r = 4
  const ctx = new DrawContext()
  ctx.size = new Size(width, H)
  ctx.opaque = false
  ctx.respectScreenScale = true
  const xOf = (m) => (m / 1440) * width
  const clip = new Path()
  clip.addRoundedRect(new Rect(0, 0, width, H), r, r)
  ctx.addPath(clip)
  ctx.setFillColor(day.status === "emergency" ? C.off : C.on)
  ctx.fillPath()
  if (day.status !== "emergency") {
    for (const i of day.intervals || []) {
      const a = xOf(toMin(i.from)), b = xOf(toMin(i.to))
      ctx.setFillColor(i.kind === "maybe" ? C.maybe : C.off)
      const L = a <= 0.5, R = b >= width - 0.5
      if (!L && !R) { ctx.fillRect(new Rect(a, 0, b - a, H)); continue }
      const p = new Path()
      p.addRoundedRect(new Rect(a, 0, b - a, H), r, r)
      ctx.addPath(p); ctx.fillPath()
      const x0 = L ? a + r : a, x1 = R ? b - r : b
      if (x1 > x0) ctx.fillRect(new Rect(x0, 0, x1 - x0, H))
    }
  }
  return ctx.getImage()
}

// ---------- віджет ----------
async function build() {
  const family = config.widgetFamily || "medium"
  const now = kyivNow()
  const { data, offline } = await loadRegion()
  const days = data && data.groups ? data.groups[group] : null
  const day = days ? days.find((d) => d.date === now.date) : null
  const st = stateNow(day, now.min)
  // Завтра показуємо, лише коли графік уже опубліковано
  const tom = days ? days.find((d) => d.date === addDay(now.date)) : null
  const hasTom = !!(tom && tom.status && tom.status !== "unknown")

  const w = new ListWidget()
  w.backgroundColor = C.bg
  const siteUrl = DATA_URL.replace(/data\/?$/, "")
  w.url = `${siteUrl}?r=${encodeURIComponent(region)}&g=${encodeURIComponent(group)}`

  // наступне оновлення: через 15 хв або на найближчій зміні стану
  let nextMs = 15 * 60 * 1000
  for (const i of (day && day.intervals) || []) {
    for (const m of [toMin(i.from), toMin(i.to)]) {
      if (m > now.min) nextMs = Math.min(nextMs, (m - now.min) * 60 * 1000 + 30 * 1000)
    }
  }
  w.refreshAfterDate = new Date(Date.now() + nextMs)

  // Віджети для екрана блокування
  if (family === "accessoryRectangular" || family === "accessoryInline" || family === "accessoryCircular") {
    if (family === "accessoryCircular") {
      const t = w.addText(group); t.font = Font.heavySystemFont(18); t.centerAlignText()
      const s = w.addText(st.kind === "on" ? "є" : st.kind === "off" ? "немає" : "?"); s.font = Font.systemFont(10); s.centerAlignText()
    } else {
      const t = w.addText(`⚡ ${group} · ${st.text}`); t.font = Font.semiboldSystemFont(13)
      if (family === "accessoryRectangular") {
        t.lineLimit = 1; t.minimumScaleFactor = 0.7
        const tt = w.addText(`Сьогодні: ${dayText(day)}`); tt.font = Font.systemFont(12); tt.lineLimit = 1; tt.minimumScaleFactor = 0.6
        if (hasTom) { const tm = w.addText(`Завтра: ${dayText(tom)}`); tm.font = Font.systemFont(12); tm.lineLimit = 1; tm.minimumScaleFactor = 0.6 }
      }
    }
    return w
  }

  if (!data || !days) {
    w.setPadding(14, 14, 14, 14)
    const t = w.addText(`Група ${group}`); t.font = Font.heavySystemFont(22); t.textColor = C.ink
    w.addSpacer(6)
    const m = w.addText(data ? "Такої групи немає в цьому регіоні" : "Немає з’єднання з сайтом")
    m.font = Font.systemFont(12); m.textColor = C.muted
    return w
  }

  const small = family === "small"
  w.setPadding(small ? 12 : 14, small ? 14 : 16, small ? 10 : 12, small ? 14 : 16)

  // Верх: група + стан
  const top = w.addStack()
  top.centerAlignContent()
  const left = top.addStack()
  left.layoutVertically()
  const lbl = left.addText("ГРУПА")
  lbl.font = Font.semiboldSystemFont(10); lbl.textColor = C.muted
  const g = left.addText(group)
  // коли є рядок «Завтра», трохи зменшуємо номер групи, щоб усе влізло
  g.font = Font.heavySystemFont(hasTom ? (small ? 28 : 30) : (small ? 34 : 38)); g.textColor = C.ink
  g.minimumScaleFactor = 0.6; g.lineLimit = 1
  top.addSpacer()

  if (!small) {
    const pill = top.addStack()
    pill.setPadding(5, 10, 5, 10)
    pill.cornerRadius = 12
    pill.backgroundColor = st.kind === "off" ? C.off : st.kind === "unknown" ? C.unknown : new Color("#FFC531", 0.25)
    const pt = pill.addText(st.text)
    pt.font = Font.semiboldSystemFont(12)
    pt.textColor = st.kind === "off" ? Color.white() : C.ink
  }

  if (small) {
    const s = w.addText(st.text)
    s.font = Font.semiboldSystemFont(12)
    s.textColor = st.kind === "off" ? C.now : C.ink
    s.lineLimit = 1; s.minimumScaleFactor = 0.7
  }

  w.addSpacer()

  // Низ: графік на сьогодні
  const barW = small ? 130 : 300
  const img = w.addImage(drawBar(day, now.min, barW))
  img.imageSize = new Size(barW, 44)
  img.centerAlignImage()

  if (!small) {
    w.addSpacer(4)
    const foot = w.addStack()
    let text = "Графік на сьогодні ще не опубліковано"
    if (day && day.status === "no-outages") text = "Сьогодні відключень не заплановано"
    else if (day && day.status === "emergency") text = "Аварійні відключення"
    else if (day && day.intervals && day.intervals.length)
      text = "Без світла: " + day.intervals.map((i) => `${i.from}–${i.to}${i.kind === "maybe" ? "?" : ""}`).join(", ")
    const ft = foot.addText(text)
    ft.font = Font.mediumSystemFont(11); ft.textColor = C.muted; ft.lineLimit = 1; ft.minimumScaleFactor = 0.7
    foot.addSpacer()
    if (offline) { const o = foot.addText(" ⚠︎"); o.font = Font.systemFont(11); o.textColor = C.muted }
  }

  // Рядок «Завтра»: тонка смуга + інтервали (з’являється, щойно графік опублікують)
  if (hasTom) {
    w.addSpacer(small ? 4 : 5)
    const row = w.addStack()
    row.centerAlignContent()
    const lt = row.addText("Завтра")
    lt.font = Font.semiboldSystemFont(small ? 9 : 11); lt.textColor = C.ink
    row.addSpacer(6)
    const mW = small ? 84 : 140
    const mi = row.addImage(drawMini(tom, mW))
    mi.imageSize = new Size(mW, small ? 8 : 10)
    if (!small) {
      row.addSpacer(8)
      const tt = row.addText(dayText(tom))
      tt.font = Font.mediumSystemFont(11); tt.textColor = C.muted; tt.lineLimit = 1; tt.minimumScaleFactor = 0.6
    }
    row.addSpacer()
  }
  return w
}

const widget = await build()
if (config.runsInWidget) {
  Script.setWidget(widget)
} else {
  await widget.presentMedium()
}
Script.complete()
