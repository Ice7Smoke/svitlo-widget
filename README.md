# Світло — графік відключень з віджетом

Сайт, на якому людина обирає будь-який регіон України і свою групу та отримує:
- **картку з графіком** на сьогодні: номер групи зверху, смуга на 24 години знизу;
- **іконку на головний екран** (PWA), яка відкривається одразу на її групі;
- **віджет для iPhone** через безкоштовну програму Scriptable;
- **віджет для Android**: невеликий застосунок (APK), що ставиться без Google Play.

Усе працює безкоштовно на GitHub: хостинг (GitHub Pages), оновлення графіків
кожні 15 хв (GitHub Actions) і збірка Android-застосунку.

Графіки беруться з офіційних сайтів обленерго через відкриту бібліотеку
[ua-outages](https://github.com/hukpo/ua-outages) (MIT). Вінниччина, Херсонщина,
Луганщина та Крим цією бібліотекою поки не покриті.

## Як запустити (≈10 хвилин)

1. **Створіть публічний репозиторій** на GitHub, наприклад `svitlo-widget`.
   Він має бути публічним, бо тоді GitHub Actions і Pages безкоштовні без лімітів.
2. **Завантажте файли проєкту** в репозиторій: Add file → Upload files → перетягніть
   вміст папки (разом із прихованою папкою `.github`) → Commit.
   > Якщо браузер не бачить `.github`, створіть файли вручну: Add file → Create new file →
   > назва `.github/workflows/update.yml`, вставте вміст. Те саме для `android.yml`.
3. **Дозвольте Actions записувати:** Settings → Actions → General →
   Workflow permissions → *Read and write permissions* → Save.
4. **Запустіть збір даних:** Actions → «Оновлення графіків і сайту» → Run workflow.
   Після першого запуску з'явиться гілка `gh-pages`.
5. **Увімкніть сайт:** Settings → Pages → Source: *Deploy from a branch* →
   Branch: `gh-pages`, папка `/ (root)` → Save.
   Через 1–2 хв сайт буде за адресою `https://ВАШ-НІК.github.io/svitlo-widget/`.
6. **Зберіть Android-віджет:** Actions → «Збірка Android-віджета» → Run workflow.
   APK з'явиться в Releases (тег `android`), і кнопка «Завантажити APK» на сайті запрацює.

Далі все оновлюється само: графіки кожні 15 хв, сайт і APK — після кожної зміни коду.

## Структура

```
site/                 сайт (копіюється в gh-pages)
  index.html          сторінка: вибір регіону/групи, картка, інструкції
  widget-ios.js       скрипт віджета для Scriptable (сайт підставляє регіон і групу)
  manifest.webmanifest, sw.js, icons/   — для встановлення на головний екран
scripts/fetch.mjs     збирає графіки всіх регіонів у data/*.json
android/              Android-застосунок з віджетом (Java, без сторонніх бібліотек)
.github/workflows/
  update.yml          кожні 15 хв: дані + сайт → гілка gh-pages
  android.yml         збірка APK → реліз «android»
```

### Формат даних

`data/regions.json`: список регіонів і груп.
`data/<регіон>.json`: для кожної групи масив днів (сьогодні й завтра):

```json
{ "date": "2026-11-29", "status": "scheduled",
  "intervals": [ { "from": "08:00", "to": "11:30", "kind": "off" } ] }
```

`status`: `scheduled`, `no-outages`, `emergency` або `unknown` (графік ще не опубліковано).
`kind`: `off` означає, що світла немає, `maybe` — можливе відключення.

## Чи потрібні гроші

Ні. GitHub Pages і Actions для публічного репозиторію безкоштовні.
Власний домен не обов'язковий (≈$10–15/рік, якщо захочете).

## Важливо знати

- **GitHub вимикає розклад**, якщо в репозиторії 60 днів не було комітів.
  Тоді прийде лист; достатньо натиснути «Enable workflow» або зробити будь-який коміт.
- **Розклад GitHub не точний**: запуски «кожні 15 хв» інколи відбуваються із затримкою.
- **Віджет iPhone** оновлюється тоді, коли дозволяє iOS (зазвичай кожні 15–30 хв).
- **Підпис Android-застосунку.** Без власного ключа APK підписується тимчасовим ключем,
  який зберігається в кеші GitHub. Якщо кеш зникне (після ≈7 днів без збірок),
  нова версія не встановиться поверх старої: видаліть старий застосунок і поставте новий.
  Щоб цього уникнути, створіть ключ (`keytool -genkeypair -v -keystore release.jks
  -keyalg RSA -keysize 2048 -validity 10000 -alias svitlo`) і додайте в
  Settings → Secrets → Actions: `KEYSTORE_BASE64` (вміст файлу в base64),
  `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD`.
- Дані неофіційні: завжди перевіряйте графік на сайті свого обленерго.

## Локальна перевірка збору даних

```bash
git clone --depth 1 https://github.com/hukpo/ua-outages vendor/ua-outages
(cd vendor/ua-outages && npm install && npm run build --if-present)
npm install --no-save ./vendor/ua-outages
node scripts/fetch.mjs out/data
```
