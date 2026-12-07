# Мэдээллийн эх сурвалжууд (Phase 0 судалгаа)

> Судалсан огноо: 2026-12-05. Монголын IP (локал Mac)-аас `curl`-ээр шалгасан. GitHub runner-аас хандах шалгалт хараахан хийгдээгүй (§7).
> UA: `MSE-Insight-Bot/1.0`, сайт бүрт ≤1 хүсэлт/сек.

## Хураангуй

| Эх сурвалж                | Технологи                         | Өгөгдөл авах арга                                                                   | robots.txt                       | Дүгнэлт                                                         |
| ------------------------- | --------------------------------- | ----------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------- |
| **mse.mn**                | Next.js App Router (RSC)          | Зах зээлийн өгөгдөл **зөвхөн client-side `/api`-аас** ачаалагддаг. `/news/*` нь SSR | `Disallow: /api, /_next, /login` | ⚠️ **Хэсэгчлэн.** Ханш/OHLCV/жагсаалтыг HTML-ээс авах боломжгүй |
| **mongolbank.mn**         | Server HTML + Vue + JSON endpoint | `POST /mn/<page>/data?startDate=&endDate=` → JSON                                   | `Allow: /`                       | ✅ **Тийм.** Ханш, бодлогын хүү, инфляци                        |
| **stat.mongolbank.mn**    | React SPA + JSON API              | `POST https://stat.mongolbank.mn/api/...`                                           | `Allow: /`                       | ✅ **Тийм.** Хадгаламжийн хүү (report 142)                      |
| **frc.mn**                | Angular SPA                       | `www.frc.mn:5001/api/` (мэдээ, баримт бичиг)                                        | robots.txt байхгүй (404)         | ❌ Компанийн санхүүгийн тайлан бүтэцтэй хэлбэрээр **байхгүй**   |
| **1212.mn / data.nso.mn** | Next.js (client-side)             | Тодорхойгүй. Browser-ийн Network шалгалт хэрэгтэй                                   | 1212: `Disallow: /api`           | ❓ Нээлттэй. CPI-г Монголбанкнаас авч болно                     |

---

## 1. mse.mn

### Бүтэц

- Next.js App Router. HTML-д `self.__next_f.push(...)` RSC payload байдаг. `__NEXT_DATA__` байхгүй.
- Шалгасан хуудсууд: `/live-market`, `/todays-trade`, `/stock-list`, `/stock-screening`, `/mse-index`, `/trade-history`, `/trade-daily-report`, `/company-profile`, `/companies-info`, `/market`, `/trade`.
  - Бүгд **skeleton placeholder** (`/todays-trade`-д 762, `/live-market`-д 203 skeleton элемент) ирдэг. Тоон өгөгдөл 0, "ХК" гэсэн компанийн нэр 0.
  - RSC payload-д зөвхөн layout, metadata байдаг. Өгөгдөл browser дээр ачаалагдсаны дараа same-origin хүсэлтээр (бараг лавтай `/api/*`) ирдэг. Гадаад API host байхгүй (зөвхөн GTM, сошиал).
- `robots.txt`:
  ```
  User-Agent: *
  Allow: /
  Disallow: /api
  Disallow: /_next
  Disallow: /login
  Sitemap: https://mse.mn/sitemap.xml
  ```

### HTML-ээр (robots-д нийцүүлэн) АВЧ БОЛОХ зүйлс

| Өгөгдөл                    | URL                                                          | Формат                                   | Жишээ                                                                                                                                                                                       |
| -------------------------- | ------------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Өдрийн арилжааны хураангуй | `/news/<slug>` (жишээ: `/news/april-27-2026-trading-report`) | SSR HTML, англи текст                    | `Total trade: MNT 14,119,403,207`, `MSE Top 20 index: -0.87%, 50,870.86 points`, `Increased: 17 companies`, `Top performers: Erdenes solutions JSC (AMT +11.24%), …`, Монголбанкны USD ханш |
| Ногдол ашгийн мэдэгдэл     | `/news/<slug>`, ангилал "Ногдол ашиг" (`#dividend`)          | SSR HTML + PDF (`/uploads/images/*.pdf`) | `distribute dividends of MNT 43.44 per share from the company’s 2025 net profit … paid … before April 30, 2026`                                                                             |
| Мэдээний жагсаалт          | `/sitemap.xml`                                               | XML                                      | Шинэ мэдээг илрүүлэхэд ашиглана                                                                                                                                                             |

- Өдрийн мэдээнээс: TOP-20 индексийн утга/өөрчлөлт, нийт арилжааны дүн, зах зээлийн үнэлгээ, өссөн/буурсан тоо, топ 3 өсөлт/бууралт (тикер + %).

### Өдрийн арилжааны мэдээ → `data/market/daily.json`, `data/market/top20.json` (2026-12-07)

- Sitemap-д ~2,700 монгол (`…-odriin-ariljaany-medee[-N]`, `ariljaany-medee-N`) ба 32 англи (`…-trading-report`) мэдээ, 2014-08-аас. ЗГҮЦ-ны `…-ariljaany-medeelel` орохгүй.
- Задлагч: `scripts/sources/mse/trading-report.ts`, бодит fixture-тэй тест: `trading-report.test.ts`. Task: `taskTradingReports` (daily-д өдөрт 40, `pnpm backfill:market`-аар олноор).
- Бичвэрийн хэлбэр онтой хамт өөрчлөгдсөн: "ТOП-20" (латин O), "TOP 20", 2015–2017 онд MSE ALL индекс (`mseAll` талбарт тусад нь), "0.55%-иар өсч" / "1.86 хувиар өссөн" / "-1.55% хувиар буурч".
- **Эх мэдээний алдаа:** их биед өмнөх мэдээнээс хуулсан хуучин огноо үлддэг (гарчиг "3-Р САРЫН 11", их бие "10-ны өдөр") тул арилжааны өдрийг **гарчгаас** түрүүлж авна. Өөрчлөлтийн тэмдэг буруу бичигдсэн ("0.5%-иар буурч" гэсэн ч өссөн) тохиолдолд түвшингээс тооцоолсонтой хэмжээ нь таарвал тэмдгийг засна (`reconcileIndexSign`). Хэмжээ нь буруу бичигдсэн цөөн мэдээ (жишээ: 2026-02-03 "0.03%", бодит −0.30%) хэвээр үлдэнэ. Индексийн **түвшин** (нэгж) нь найдвартай тул TOP-20 цувааг түвшингээс бүтээнэ.
- Хувьцаа тус бүрийн ханш эдгээр мэдээнд байхгүй (зөвхөн топ 3 өсөлт/бууралт).
- Ногдол ашгийн мэдээнээс: компани, нэгж хувьцаанд ногдох дүн, тайлант жил, тараах хугацаа. **Бүртгэлийн огноо ихэвчлэн "ТБХ-ын бүртгэлийн өдөр" гэх мэт текстээр ирдэг тул бүрэн бүтэцтэй биш.**

### mse.mn `/api`-ийн хамгаалалт (2026-12-05 шалгасан)

Хэрэглэгч MSE-ээс утсаар "scrape хийж болно, API байхгүй" гэсэн хариу авсан тул `/api`-г ашиглах боломжийг шалгав. `trade-history` хуудасны JS кодод дараах хамгаалалт байна:

- Хуудас ачаалагдахад `POST /api/auth/session-token` (cookie-тэй) дуудаж token авна. Амжилтгүй бол `/error?reason=bot-detection` руу шилжүүлнэ.
- `navigator.webdriver`, Puppeteer, Playwright-ийн шинжийг шалгаж, илэрвэл `[SCRAPER-BLOCKED] Headless browser detected` гэж `/error?reason=automated-access` руу шилжүүлнэ.
- Арилжааны өгөгдлийн хүсэлт бүр token шаардана (`[TRADING-DATA-BLOCKED] Attempted to fetch without session token`).

➡️ Арилжааны өгөгдлийг автоматаар авахыг MSE техникийн түвшинд зориуд хаасан. Утсаар өгсөн аман зөвшөөрөл энэ хамгаалалтыг тойрох үндэслэл болохгүй тул **бичгээр** зөвшөөрөл (эсвэл API түлхүүр, IP whitelist) авах хүртэл scraper бичихгүй. Захидлын ноорог: `docs/mse-data-request.md`.

**2026-12-05 шинэчлэл:** Хэрэглэгч MSE-ээс бичгээр зөвшөөрөл авснаа мэдэгдсэн. Өөрийгөө тодорхойлсон User-Agent-аар (`MSE-Insight-Bot/1.0 (+https://github.com/Nyamkaann/tbc-insight)`) `POST /api/auth/session-token` дуудахад сервер `403 {"error":"BLOCKED_BOT","message":"Automated access not permitted"}` буцаасан. Browser мэт харагдуулж (User-Agent хуурамчаар солих гэх мэт) тойрохгүй. MSE-ийн IT-ээс энэ User-Agent-ийг allowlist-д оруулах, эсвэл API түлхүүр/IP whitelist олгохыг хүсэх шаардлагатай. Endpoint-ууд: `GET /api/allCompanies?lang=`, `GET /api/tradeHistory?id=&sdate=&edate=&lang=` (session token шаардана).

### HTML-ээр АВАХ БОЛОМЖГҮЙ зүйлс (зөвхөн `/api`)

- Хувьцаа тус бүрийн intraday ханш, хаалтын ханш, OHLCV түүх
- Хувьцааны жагсаалт (тикер, салбар, хувьцааны тоо), зах зээлийн үнэлгээ хувьцаа бүрээр
- Компанийн санхүүгийн тайлан (`/companies-report`, `/company-reports`)
- TOP-20 / MSE A индексийн түүх

➡️ **Энэ бол төслийн гол blocker.** Screener, хувьцааны дэлгэрэнгүй, scoring, backtest бүгд эдгээрээс хамаарна. Шийдлийн хувилбарууд `docs/architecture.md` §2-т байна. Нээлттэй асуулт Q1.

### Хуучин эх сурвалжууд

- `https://mse.mn/en/company_allcontent/0?page=N` (хуучин сайтын тайлангийн жагсаалт) → **404**. Шинэ сайт руу шилжсэн.
- `old.mse.mn`, `issuers.mse.mn`, `members.mse.mn`: журмын PDF-үүд байгаа. Ханшийн өгөгдлийн эх сурвалж биш.

---

## 1a. marketinfo.mn — хувьцааны ханш (2026-12-07)

marketinfo.mn (React SPA, өгөгдөл нь `https://service.marketinfo.mn`) нь MSE-ийн арилжааг дахин түгээдэг. robots.txt
бүгдийг зөвшөөрдөг. **Хэрэглэгчийн шийдвэр (2026-12-07):** хувьцаа тус бүрийн ханшийг эндээс авна.

- Зөвхөн нэвтрэлтгүй хоёр endpoint: `/mse/trades` (сүүлийн арилжааны өдрийн хувьцаа бүрийн OHLCV) ба
  `/data/company` (187 компанийн сүүлийн хаалт). Ханшийн түүх (`/data/company/hansh/tuuh/…`) нь 401 буцаадаг
  (нэвтрэлт, төлбөртэй хэсэг) → хандахгүй, хамгаалалтыг тойрохгүй. Бусад хаалттай замыг `config/sources.ts`-д хаасан.
- Түүх байхгүй тул өдрийн барыг 2026-12-07-ноос эхлэн өөрсдөө хуримтлуулна (`historyStart`). Өмнөх жишээ түүхийг хаясан.
- Арилжаагүй хувьцааны ханш = сүүлийн хаалт (`lastClose`). Олон жил арилжаагүй хувьцааны "өөрчлөлтийг" тооцохгүй.
- Daily job (`taskMarketinfoPrices`) + `pnpm scrape:prices`. Intraday job-д provider нэмсэн ч 15 минут тутмын
  schedule-ийг идэвхжүүлээгүй (хэрэглэгчийн зөвшөөрлөөр асаана).
- **Эрсдэл:** үйлчилгээний нөхцөлийн 2.9 (арилжааны зорилгоор ашиглахыг хориглоно), 3.1 (хэм хэмжээнээс хэтрүүлэн
  хуулбарлахыг хориглоно). Эх сурвалжийг сайтад заана. Бичгэн зөвшөөрөл эсвэл MSE-ийн албан ёсны эх сурвалж олдвол
  солино.

`pnpm verify:marketinfo` нь marketinfo-ийн өдрийн нэгтгэлийг mse.mn-ийн арилжааны мэдээтэй тулгана (компанийн тоо,
өссөн/буурсан, дүн, ширхэг, үнэлгээ, хамгийн их өссөн/буурсан). Зөрүүтэй бол exit 1.

## 1b. open.mse.mn (MSE Open System)

> Хэрэглэгчийн санал болгосноор 2026-12-05-нд судалсан.

- `robots.txt`: `User-agent: * / Disallow:` (бүгдийг зөвшөөрсөн). Laravel маягийн server-rendered HTML + Bootstrap.
- **Гэхдээ** `/securities/` замд MSE өөрөө **anti-scraping хамгаалалт** суулгасан (`/assets/js/botblock.js`, `window.MSE_BOTBLOCK = {"enabled":true,"prefixes":["/securities/"]}`). Тайлбар нь _"Anti-scraping client"_. Энэ нь:
  1. headless browser (`navigator.webdriver`, Puppeteer, Playwright)-ийг илрүүлбэл `/error?reason=automated-access` руу чиглүүлдэг,
  2. `/securities/*` доорх өгөгдлийн fetch бүрт `POST /api/auth/session-token`-оос авсан `X-Session-Token` шаарддаг (403 `SESSION_REQUIRED`).
- ➡️ Эзэмшигч автомат хандалтыг **илт хориглосон** тул энэ хамгаалалтыг тойрох (token-ийг програмаар авах, headless шинжийг нуух) scraper **бичихгүй**. Хамгаалагдсан өгөгдөл: арилжаа/ханшийн chart (`stock-chart.js`, amCharts), санхүүгийн тайлан (`/securities/{id}/financials/filter`), хувьцаа эзэмшигчид, ТУЗ (`/securities/{id}/tab/*`).

| Хуудас                                                     | Хамгаалалт       | Агуулга                                                                                                                                                                        | Ашиглах эсэх                                                                                                        |
| ---------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `/` (хайлтын хуудас)                                       | Prefix-д ороогүй | 278 үнэт цаасны `<select>` (дотоод id → `UYN - Монгол савхи ХК`), 24 мэдээллийн ангилал                                                                                        | ✅ Master жагсаалт, alias                                                                                           |
| `/?security={id}&category={c}&range=…&startdate=&enddate=` | Prefix-д ороогүй | Мэдээллийн жагсаалт: үнэт цаас, төрөл, **нийтлэгдсэн огноо** (жишээ: АПУ, "Санхүү тайлан", 2026-07-28 / 2026-02-28 / 2025-07-21…). Ангилал 9 = Санхүү тайлан, 14 = Ногдол ашиг | ✅ Тайлан, ногдол ашиг **хэзээ нийтлэгдсэн** (look-ahead bias-д хэрэгтэй). Агуулга нь `/securities/` руу холбогддог |
| `/securities` (жагсаалт), `/securities/{id}`               | ⚠️ Prefix дотор  | Ангилал (I/II/III, хасагдсан), компанийн хаяг, захирал, мэдээний жагсаалт                                                                                                      | ❌ Эзэмшигчийн хүсэл зоригийг хүндэтгэж ашиглахгүй (Q1)                                                             |

Иймд open.mse.mn нь **ханш, санхүүгийн тайлангийн blocker-ийг шийдэхгүй**. Харин MSE-д хандах албан хүсэлтэд "open.mse.mn-ийн өгөгдлийг API/CSV хэлбэрээр авах" гэдгийг тодорхой оруулах үндэслэл болно.

## 2. mongolbank.mn ✅

`robots.txt`: `User-agent: * / Allow: /`. Хуудсууд нь Vue template (`${ … }`), өгөгдөл нь `bom.http(1, "/<lang>/<page>/data", "post", params)`-аар ирдэг. **Параметрүүд query string-ээр** дамждаг (axios `params`).

| Өгөгдөл                              | Endpoint                                                                                                     | Хариу (жишээ)                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Албан ханш (бүх валют, өдөр бүр)     | `POST https://www.mongolbank.mn/mn/currency-rates/data?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD`              | `{"success":true,"data":[{"RATE_DATE":"2026-12-05","USD":"3,613.08","EUR":"3,903.39","CNY":"541.59",…}]}`    |
| Бодлогын хүү (өөрчлөлтийн огноогоор) | `POST …/mn/policy-interest-rate/data?startDate=2016-01-01&endDate=…`                                         | `{"EFFECTIVE_FROM":"2016-01-14","POLICY_RATE":"12.00","REPO":"12.50","OVERNIGHT_DEPOSIT":"10.00",…}`         |
| Инфляци (сар бүр)                    | `POST …/mn/inflation/data?startDate=YYYY-MM&endDate=YYYY-MM`                                                 | `{"STAT_DATE":"2024-01","STATE_MONTHLY":"0.8","STATE_YEARLY":"6.7","CORE_YEARLY":"7.0","UB_YEARLY":"7.2",…}` |
| Бусад боломжит                       | `/monia/data`, `/currency-rate-movement/data`, `/international-reserves/data`, `/gold-and-silver-price/data` | (шалгаагүй)                                                                                                  |

- Тоонууд нь мянгатын таслалтай **string** (`"3,613.08"`) → normalize хэрэгтэй.
- Алдаа гарвал `{"success":false,"data":"Тохирох үр дүн олдсонгүй."}`-г HTTP 200-тай буцаадаг → zod-оор `success`-ийг заавал шалгана.
- `/mn/currency-rates` хуудас өөрөө reCAPTCHA script ачаалдаг (зөвхөн санал хүсэлтийн форм дээр), **data endpoint-д reCAPTCHA шаардлагагүй** (2026-12-05-нд шалгасан). Хэрэв ирээдүйд шаарддаг болбол **тойрохгүй**, эх сурвалжийг солино.
- `frc.mn` bundle дотор `https://www.mongolbank.mn/mn/currency-rate/data?startDate=` гэсэн хуучин замыг ашигласан байна (одоо 404).

## 3. stat.mongolbank.mn ✅

React SPA. API үндэс: `https://stat.mongolbank.mn/api/`. `robots.txt`: `Allow: /`.

- Бүх дуудлага `POST`. Body байхгүй үед `Content-Length: 0` эсвэл `Origin` header шаардлагатай (байхгүй бол 500 буцаана).

| Endpoint                              | Тайлбар                                                                                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `report/main?lang=mn&parentId=10`     | Мөнгө, банкны үзүүлэлтийн бүлгүүд (id 140 = "Банкны салбарын хүү, хугацаа": _"Олгосон зээлийн хүү 17.6%, Шинэ хадгаламжийн хүү 11.6%"_, 2026 оны 10-р сар) |
| `report/list?lang=mn&parentId=140`    | `142 Хадгаламжийн хүү`, `143 Харилцахын хүү`, `171–174 ЖДХүү/ЖДХугацаа`                                                                                    |
| `indicator/list?lang=mn&reportId=142` | Үзүүлэлтийн жагсаалт (Phase 2-т)                                                                                                                           |
| `indicator/data?lang=mn`              | JSON body: `{id, parentId, rCheck, cycle_data:{interval, year_start, mq_start, day_start, year_end, mq_end, day_end}, indicators:[…]}`                     |
| `report/main?lang=mn&parentId=20`     | Гадаад сектор (төлбөрийн тэнцэл)                                                                                                                           |

- Шинэчлэлт сар бүр (≈1 сарын хоцрогдолтой). `weekly.yml` хангалттай, сар бүр ч болно.

## 4. frc.mn ❌ (санхүүгийн тайлангийн хувьд)

- Angular SPA. API: `https://www.frc.mn:5001/api/` (`news/search?menuid=`, `document/get?id=`, `menu/...`). `robots.txt` байхгүй (404).
- Агуулга: зохицуулагчийн мэдээ, журам, жилийн тайлан, "Financial Market Review" PDF, _"Open joint stock companies listed on the MSE (JSC) 2023"_ PDF.
- **Компани тус бүрийн баланс/орлогын тайлан frc.mn-д бүтэцтэй хэлбэрээр нийтлэгддэггүй.** Бүртгэлтэй компаниудын тайлан mse.mn-ийн "Компанийн тайлан" хэсэгт (`/api`-аар) байна.
- Ашиглаж болох хэсэг: зах зээлийн нэгдсэн тоймын PDF (улирал бүр), компанийн тоо г.м. Хувьцааны scoring-д хангалтгүй.
- ➡️ Техникийн даалгаварт "frc.mn: санхүүгийн тайлан" гэсэн нь бодит байдалтай таарахгүй байна. Нээлттэй асуулт Q2.

## 5. 1212.mn / data.nso.mn ❓

- `www.1212.mn`: Next.js. `robots.txt`: `/api`, `/admin` хаалттай. `/mn`, `/en`, `/uploads` нээлттэй. Хүснэгтийн хуудсууд: `/mn/statcate/table/<ангилал>`.
- `data.nso.mn` (шинэ өгөгдлийн портал), `datalab.nso.mn`, `metadata.nso.mn`: Next.js, өгөгдөл client-side. Хуучин PXWeb (`data.1212.mn`) **DNS-ээр хандагдахгүй** болсон.
- Ашиглах нөхцөл: `https://www.1212.mn/mn/terms_of_use` (эх сурвалжийг заан ашиглахыг зөвшөөрдөг эсэхийг Phase 2-т уншиж баталгаажуулна).
- **CPI/инфляцийг Монголбанкны `/inflation/data` (ҮСХ-ны тоо)-аас авч болно** → 1212-ийн хамаарал зөвхөн ДНБ-ий өсөлт. ДНБ улирал бүр гардаг тул эхний ээлжинд `data/macro/gdp.json`-ийг гараар (эх сурвалжийн линктэй) хөтөлж, Phase 2-т data.nso.mn-ийн endpoint-ийг browser-оор олно.

---

## 6. Арилжааны цаг (MSE)

| Үе                                           | Цаг (ULAT, UTC+8) | UTC         |
| -------------------------------------------- | ----------------- | ----------- |
| Нээлтийн дуудлага худалдаа (opening auction) | 09:40–10:00       | 01:40–02:00 |
| Тасралтгүй арилжаа                           | 10:00–13:00       | 02:00–05:00 |
| Хаалтын ханш нийтлэх                         | 13:00–13:05       | 05:00–05:05 |

- Эх сурвалж: MSE-ийн хуучин "About us" хуудас, markethours.io, tradinghours.com (XULA). Нэг aggregator 10:00–16:00 гэсэн (outlier). **Одоогийн mse.mn дээр баталгаажаагүй** → assumption A3.
- Тооцоо: T+1 (`/news/settlement-cycle-for-domestic-equity-market-switched-to-t-1`).
- Intraday cron: `*/5 1-5 * * 1-5` (UTC). Script доторх ULAT цаг + `config/holidays.json` шалгалт 09:40–13:10-аас гадуур бол шууд зогсоно.
- Daily cron: 13:30 ULAT = `30 5 * * 1-5`. Шөнийн compute: 02:00 ULAT = `0 18 * * *` (UTC, өмнөх өдөр).
- Баярын өдрүүд 2026–2027: Шинэ жил (1/1), Цагаан сар (3 өдөр, сарны тооллоор), Эмэгтэйчүүдийн өдөр (3/8), Хүүхдийн баяр (6/1), Наадам (7/11–7/15), Чингис хааны өдөр (сарны тооллоор), Тусгаар тогтнолын өдөр (11/26), Үндэсний эрх чөлөөний өдөр (12/29). MSE-ийн албан хуанлиар баталгаажуулна (Q5).

## 7. GitHub runner-аас хандах шалгалт (хийгдээгүй)

Public repo үүсгэсний дараа `workflow_dispatch`-тэй `probe.yml` ажиллуулж, 5 сайт тус бүрийн status code, хариуны хэмжээ, хугацааг бүртгэнэ. Push хийх тул тусад нь зөвшөөрөл асууна. Блоклогдвол: self-hosted runner (Монгол дахь машин / Raspberry Pi / VPS) → ижил workflow, `runs-on: self-hosted`.

## 8. Fixture-ууд (scratchpad-д хадгалсан, Phase 2-т `tests/fixtures/`-д шилжүүлнэ)

- `mse/news_april-27-2026-trading-report.html`: өдрийн хураангуй
- `mse/news_dividend-declaration-by-mongolian-stock-exchange-jsc.html`: ногдол ашиг
- `mse/{live-market,todays-trade,stock-list,…}.html`: skeleton (сөрөг тест: "өгөгдөл байхгүй" гэдгийг илрүүлэх)
- `other/mb_currency-rates.json`, `other/mb_policy.json`, `other/mb_infl.json`
- `other/smb_p10.json`, `other/smb_140.json`

## 9. Кирилл / тоон normalize хийх тохиолдлууд (ажиглагдсан)

- `"3,613.08"` (мянгатын таслал, string), `"12.00"`, `null`
- `"Нийт 56.1 их наяд ₮"`, `"сая төг"`, `"сая $"`: нэгжийн үгс (мян., сая, тэрбум, их наяд)
- Англи мэдээнд `MNT 14,119,403,207`, `(AMT +11.24%)`, `-0.87%`
- Огноо: `2026-12-05`, `2026-04`, `2026 оны 10-р сар`, `2026 оны 3-р улирал`

---

## 10. Phase 2-т хэрэгжүүлсэн ingestion (2026-12-05)

| Task          | Эх сурвалж                                                                                 | Файл                                       | Давтамж                                                   | Тэмдэглэл                                                                                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fx`          | mongolbank `POST /mn/currency-rates/data?startDate&endDate`                                | `data/macro/fx.json`                       | daily                                                     | Анх 5 жилийн backfill (жилээр), дараа нь сүүлийн 14 хоног. USD, EUR, CNY, JPY, RUB, KRW, GBP. **Огнооны параметр query string-ээр** дамжина (JSON body-г тоодоггүй) |
| `policyRate`  | mongolbank `/mn/policy-interest-rate/data`                                                 | `data/macro/policy-rate.json`              | weekly                                                    | 2010 оноос                                                                                                                                                          |
| `inflation`   | mongolbank `/mn/inflation/data` (YYYY-MM)                                                  | `data/macro/cpi.json`                      | weekly                                                    | 2012 оноос. Улсын, УБ, суурь инфляци                                                                                                                                |
| `depositRate` | stat.mongolbank `POST /api/indicator/data` report 142, indicator **84982**, `interval:"3"` | `data/macro/deposit-rate.json`             | weekly                                                    | "Нийт хадгаламжийн үлдэгдэлд жигнэж тооцсон хүү (төгрөг)", 2015 оноос. Түлхүүр: `'YYYY-MM#3'`                                                                       |
| `securities`  | open.mse.mn `/` → `<select name="security">`                                               | `data/securities.json`                     | daily                                                     | ~278 үнэт цаас (хасагдсаныг оролцуулна), alias = `normalizeCompanyName()`                                                                                           |
| `disclosures` | open.mse.mn `/?range=custom&category={9,14}&startdate&enddate&page=N`                      | `data/disclosures.json`                    | daily                                                     | 20 мөр/хуудас, "Нийт: N бичлэг". Санхүүгийн тайлан (9), ногдол ашиг (14)-ийн **нийтлэгдсэн огноо**. Анх 6 жилийн backfill                                           |
| `dividends`   | mse.mn `sitemap.xml` → `/news/_nogdol-ashig_                                               | _dividend_` (≈447) → мэдээ бүрийн SSR HTML | `data/dividends.json`, `data/meta/mse-dividend-news.json` | daily                                                                                                                                                               | Нэг удаад хамгийн ихдээ 40 шинэ мэдээ (`MSE_NEWS_MAX`). DPS, нийт дүн, тайлант үе (FY/H1/H2), бүртгэлийн өдөр, олгох хугацаа |
| `gdp`         | —                                                                                          | `data/macro/gdp.json`                      | monthly (шалгалт)                                         | data.nso.mn-ийн endpoint тодорхойгүй. **Гараар** хөтөлнө                                                                                                            |
| intraday      | —                                                                                          | `public/data/live/quotes.json`             | (идэвхгүй)                                                | Зөвшөөрөгдсөн эх сурвалж байхгүй (A10)                                                                                                                              |

- mse.mn sitemap-д `lastmod` байхгүй. Өдрийн арилжааны тайлан (`trading-report`) ердөө 32 удаа орсон тул **өдрийн зах зээлийн хураангуйг эндээс тогтмол авах боломжгүй**.
- `scripts/lib/http.ts` нь `config/sources.ts`-д бүртгэлгүй host болон `disallow` замд (mse.mn `/api`, `/_next`; open.mse.mn `/securities`, `/api`) хүсэлт явуулахаас **кодын түвшинд** татгалзана (тест: `scripts/lib/http.test.ts`).

## Компаниудын санхүүгийн тайлан (mse.mn/uploads, 2026-12-05)

- Эх сурвалж: `https://mse.mn/uploads/finance/{openMseId}{он}{улирал}report.pdf`. robots.txt `/uploads`-ийг хаагаагүй, бот хамгаалалтгүй static файл, MSE-ийн бичгэн зөвшөөрөлтэй (A18). `openMseId` нь `data/securities.json`-д (APU = 90).
- Компаниуд MSE-д зөвхөн хагас жил (Q2), жилийн (Q4) тайлан өгдөг. Энэ URL хэлбэр 2025 оны жилийн тайлан хүртэл ажилладаг. MSE-ийн шинэ системд (`issuers.mse.mn/uploads/finance_reports/{id}_finance_report_pdf_{санамсаргүй}.pdf`) файлын нэр таамаглах боломжгүй, холбоос нь хамгаалалттай хуудсанд л харагдана → `imports/financials/`-ээр гараар.
- Загвар: банк бус компанид Сангийн сайдын 2017 оны 361 тоот тушаал, даатгал, ББСБ, банкинд салбарын загвар, хуучин тайлан MSE-ийн цахим системийн хэлбэр. Мөрийн код өөр өөр тул **нийт дүнгийн мөрийн нэрээр** задална (`scripts/py/financial_reports.py`). Нэгжийг "/Мянган төгрөг/" толгойгоос, ×1000 алдааг хөрш үетэй харьцуулж шүүнэ.
- 2015–2025 онд 26 компанийн ≈400 PDF-ээс 240 үе задарсан (235 текст, 5 OCR). GLMT-ийн тайлан эвдэрсэн фонттой. GLMT, SBM-ийн тайлан жишээ хэвээр.
- Скан тайлан (≈150): `scripts/py/ocr_reports.py` (tesseract `mon+eng`, `--psm 4`, хүснэгтийн шугамыг numpy-гаар арилгана) → `{pdf}.ocr.txt`. OCR үеийг дараах бүгдийг хангасан үед л ашиглана: хөрөнгө, өр, өмч гурвуулаа уншигдаж 1%-д тэнцэх; цэвэр ашгийн мөрийн хоёр багана уншигдах (нэг тоотой мөр тайлант/өмнөх үе үү тодорхойгүй); өөр үеийнхтэй давхцахгүй; тайлангийн текстэд дурдагдсан он файлын онтой таарах. Иймд ≈150-аас 5 л тэнцсэн: ихэнх скан муу (хүснэгтийн тоо эвдэрнэ), хатуу шүүлтүүр нь буруу тоо нийтлэхээс сэргийлнэ.
- Татах: `pnpm fetch:reports` (кэш `.cache/mse-reports/`, 404-ийг дахин асуухгүй). Задлах: `pnpm build:financials`.
