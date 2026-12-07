/**
 * data/** болон public/data/** доторх JSON файлуудын zod schema.
 * Scraper бичихээс өмнө, сайт уншихдаа хоёуланд нь ашиглана (нэг эх сурвалж).
 * Хувь, хүүг бутархайгаар хадгална (0.12 = 12%).
 */
import { z } from 'zod';

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
export const isoMonth = z.string().regex(/^\d{4}-\d{2}$/, 'YYYY-MM');
export const isoDateTime = z.iso.datetime({ offset: true });
export const ticker = z.string().regex(/^[A-Z0-9]{2,6}$/);
const rate = z.number().min(-1).max(5); // бутархай, -100% .. 500%

/** Бүх файлд байх нийтлэг meta */
export const fileMeta = z.object({
  source: z.string().min(1),
  sourceUrl: z.url(),
  fetchedAt: isoDateTime,
  /** true бол бодит биш жишээ өгөгдөл (UI-д тод тэмдэглэнэ) */
  sample: z.boolean().optional(),
});

// ---------- Үнэт цаас ----------
export const security = z.object({
  /** open.mse.mn дотоод id */
  openMseId: z.number().int().positive(),
  ticker,
  name: z.string().min(1),
  /** normalizeCompanyName()-ийн үр дүн, эх сурвалж хоорондын тааруулалтад */
  aliases: z.array(z.string().min(1)).min(1),
  sector: z.string().nullable().optional(),
  /** Хувьцаа эсвэл бонд/ЗГҮЦ (BD-/BL- угтвартай) */
  kind: z.enum(['equity', 'bond']),
});
export const securitiesFile = fileMeta.extend({ securities: z.array(security).min(1) });

// ---------- Макро ----------
export const fxPoint = z.object({
  date: isoDate,
  rates: z.record(z.string().regex(/^[A-Z]{3}$/), z.number().positive()),
});
export const fxFile = fileMeta.extend({ base: z.literal('MNT'), series: z.array(fxPoint).min(1) });

export const policyRateChange = z.object({
  effectiveFrom: isoDate,
  policyRate: rate,
  repo: rate.nullable(),
  overnightDeposit: rate.nullable(),
  overnightRepo: rate.nullable(),
});
export const policyRateFile = fileMeta.extend({ changes: z.array(policyRateChange).min(1) });

export const inflationPoint = z.object({
  month: isoMonth,
  yoy: rate,
  mom: rate.nullable(),
  ytd: rate.nullable(),
  coreYoy: rate.nullable(),
  ulaanbaatarYoy: rate.nullable(),
});
export const inflationFile = fileMeta.extend({ monthly: z.array(inflationPoint).min(1) });

export const depositRatePoint = z.object({ month: isoMonth, rate });
export const depositRateFile = fileMeta.extend({
  indicator: z.string(),
  monthly: z.array(depositRatePoint).min(1),
});

export const gdpPoint = z.object({ period: z.string().regex(/^\d{4}(-Q[1-4])?$/), realGrowth: rate });
export const gdpFile = fileMeta.extend({ points: z.array(gdpPoint) });

// ---------- Ногдол ашиг ----------
export const dividend = z.object({
  /** Тогтвортой түлхүүр: sourceUrl-ийн slug */
  id: z.string().min(1),
  ticker: ticker.nullable(),
  company: z.string().min(1),
  /** "FY2025" (бүтэн жил) эсвэл "2026H1" */
  period: z.string().regex(/^(FY\d{4}|\d{4}H[12])$/).nullable(),
  /** ₮ / хувьцаа */
  dps: z.number().positive(),
  totalAmount: z.number().positive().nullable(),
  recordDate: isoDate.nullable(),
  payBy: isoDate.nullable(),
  announcedAt: isoDate,
  sourceUrl: z.url(),
  /** "нэмж хуваарилна": өмнөх шийдвэр дээр нэмэгдэнэ (засвар биш) */
  additional: z.boolean().optional(),
});
export const dividendsFile = fileMeta.extend({ dividends: z.array(dividend) });

// ---------- Мэдээлэл ил тод болгол (open.mse.mn) ----------
export const disclosure = z.object({
  openMseId: z.number().int().positive(),
  company: z.string().min(1),
  ticker: ticker.nullable(),
  categoryId: z.number().int(),
  category: z.string(),
  date: isoDate,
});
export const disclosuresFile = fileMeta.extend({ items: z.array(disclosure) });

// ---------- Live ханш ----------
export const quote = z.object({
  ticker,
  price: z.number().positive(),
  prevClose: z.number().positive().nullable(),
  change: z.number().nullable(),
  changePct: z.number().nullable(),
  volume: z.number().nonnegative().nullable(),
  value: z.number().nonnegative().nullable(),
});
export const quotesFile = fileMeta.extend({ asOf: isoDateTime, quotes: z.array(quote) });

// ---------- Салбар (гараар хөтөлнө) ----------
export const sectorsFile = z.object({
  source: z.string(),
  note: z.string().optional(),
  sectors: z.record(ticker, z.string().min(1)),
});

// ---------- Ханшийн түүх ----------
/** Өдрийн OHLCV. Арилжаа хийгдээгүй өдөр мөр байхгүй (MSE-д түгээмэл). */
export const priceBar = z.object({
  d: isoDate,
  o: z.number().positive(),
  h: z.number().positive(),
  l: z.number().positive(),
  c: z.number().positive(),
  /** ширхэг */
  v: z.number().nonnegative(),
  /** арилжааны дүн ₮ */
  val: z.number().nonnegative(),
  /** өмнөх хаалт (эх сурвалжаас; түүхийн эхний өдрийн өөрчлөлтийг тооцоход) */
  pc: z.number().positive().optional(),
});
export const priceHistoryFile = fileMeta.extend({
  ticker,
  bars: z.array(priceBar),
  /** Бодит түүх эхэлсэн огноо (түүнээс өмнөх өгөгдөл байхгүй) */
  historyStart: isoDate.optional(),
  /** Эх сурвалжийн сүүлийн хаалтын ханш: арилжаа хийгдээгүй өдөр ч ханшийг мэдэхийн тулд */
  lastClose: z
    .object({ d: isoDate, c: z.number().positive(), prev: z.number().positive().optional() })
    .optional(),
});

// ---------- Санхүүгийн тайлан ----------
export const financialPeriod = z.object({
  /** "FY2025" эсвэл "2026H1" */
  period: z.string().regex(/^(FY\d{4}|\d{4}H[12])$/),
  periodEnd: isoDate,
  /** Тайлан нийтлэгдсэн огноо (look-ahead bias-аас сэргийлнэ) */
  publishedAt: isoDate,
  revenue: z.number().nullable(),
  netIncome: z.number().nullable(),
  totalAssets: z.number().nullable(),
  totalEquity: z.number().nullable(),
  totalDebt: z.number().nullable(),
  /** Тайланд эсвэл бусад бодит эх сурвалжид олдоогүй бол null (зах зээлийн үнэлгээ, EPS тооцохгүй) */
  sharesOutstanding: z.number().positive().nullable(),
  /** Тухайн үеийн нэгж хувьцаанд ногдох ногдол ашиг ₮ */
  dps: z.number().nonnegative().nullable(),
  /** Чанаргүй зээлийн харьцаа (0.035 = 3.5%): зөвхөн банк, ББСБ; тайлангийн тэмдэглэлээс гараар оруулна */
  npl: z.number().min(0).max(1).nullable().optional(),
  /** Тоог хэрхэн гаргасан: PDF-ийн текст, скан зургийн OCR, эсвэл гараар оруулсан */
  extraction: z.enum(['text', 'ocr', 'manual']).optional(),
});
export const financialsFile = fileMeta.extend({
  ticker,
  currency: z.literal('MNT'),
  periods: z.array(financialPeriod),
});

// ---------- Индекс ----------
export const indexFile = fileMeta.extend({
  name: z.string(),
  series: z.array(z.object({ d: isoDate, value: z.number().positive() })),
});

// ---------- Зах зээлийн өдрийн хураангуй (mse.mn "АРИЛЖААНЫ МЭДЭЭ") ----------
const indexLevel = z.object({ value: z.number().positive(), changePct: rate.nullable() });
const mover = z.object({ ticker, changePct: rate });
const count = z.number().int().nonnegative().nullable();
const mnt = z.number().positive().nullable();
export const marketDay = z.object({
  date: isoDate,
  publishedAt: isoDate,
  sourceUrl: z.url(),
  /** Бүх үнэт цаас, уул уурхайн бүтээгдэхүүний нийт арилжааны дүн */
  totalTurnover: mnt,
  equity: z.object({
    companies: count,
    turnover: mnt,
    volume: count,
    advancers: count,
    decliners: count,
    unchanged: count,
  }),
  top20: indexLevel.nullable(),
  mseAll: indexLevel.nullable(),
  marketCap: mnt,
  gainers: z.array(mover),
  losers: z.array(mover),
});
export const marketDaysFile = fileMeta.extend({ days: z.array(marketDay) });

// ---------- Тойм мэдээ (автоматаар бичсэн) ----------
export const reviewSection = z.object({
  id: z.string().min(1),
  /** Гарчиг: тухайн хэсгийн гол санаа ("TOP-20 индекс 0.14%-иар өслөө") */
  title: z.string().min(1),
  kicker: z.string().min(1),
  paragraphs: z.array(z.string().min(1)),
  table: z
    .object({
      columns: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    })
    .optional(),
});
export const reviewFile = z.object({
  kind: z.literal('weekly'),
  /** Даваа гарагийн огноо */
  id: isoDate,
  from: isoDate,
  to: isoDate,
  tradingDays: z.number().int().nonnegative(),
  title: z.string().min(1),
  lead: z.string().min(1),
  generatedAt: isoDateTime,
  sections: z.array(reviewSection).min(1),
  tickers: z.array(ticker),
  sources: z.array(z.object({ name: z.string(), url: z.url() })),
});

// ---------- Тооцоолсон үзүүлэлт ----------
const n = z.number().nullable();
export const stockMetricsRow = z.object({
  ticker,
  name: z.string(),
  sector: z.string().nullable(),
  sample: z.boolean(),
  price: n,
  priceDate: isoDate.nullable(),
  change1d: n,
  marketCap: n,
  eps: n,
  epsGrowth: n,
  pe: n,
  negativeEarnings: z.boolean(),
  pb: n,
  roe: n,
  roa: n,
  netMargin: n,
  debtToEquity: n,
  dps: n,
  dividendYield: n,
  payoutRatio: n,
  avgValue30: n,
  avgValue90: n,
  tradedDaysPct90: n,
  high52: n,
  low52: n,
  return6m: n,
  return12m: n,
  illiquid: z.boolean(),
  basis: z.object({
    ttm: z.string().nullable(),
    balance: z.string().nullable(),
    publishedAt: isoDate.nullable(),
    periodEnd: isoDate.nullable(),
  }),
});
export const metricsFile = z.object({
  asOf: isoDate,
  generatedAt: isoDateTime,
  sample: z.boolean(),
  rows: z.array(stockMetricsRow),
});
export const sectorMediansFile = z.object({
  asOf: isoDate,
  sectors: z.record(z.string(), z.record(z.string(), z.number().nullable())),
});

// ---------- Factor оноо ----------
const factorRecord = z.object({
  value: z.number(),
  quality: z.number(),
  dividend: z.number(),
  liquidity: z.number(),
  momentum: z.number(),
});
export const scoreRow = z.object({
  ticker,
  name: z.string(),
  sector: z.string().nullable(),
  price: z.number().nullable(),
  avgValue30: z.number().nullable(),
  tradedDaysPct90: z.number().nullable(),
  factors: factorRecord,
  missing: z.array(z.string()),
  components: z.record(z.string(), z.number()),
});
export const scoresFile = z.object({
  asOf: isoDate,
  generatedAt: isoDateTime,
  sample: z.boolean(),
  rows: z.array(scoreRow),
});

// ---------- Backtest ----------
const stats = z.object({
  months: z.number().int(),
  totalReturn: z.number(),
  cagr: z.number().nullable(),
  volatility: z.number().nullable(),
  maxDrawdown: z.number(),
});
export const backtestFile = z.object({
  asOf: isoDate,
  generatedAt: isoDateTime,
  sample: z.boolean(),
  profile: z.string(),
  costPerTrade: z.number(),
  rebalance: z.literal('monthly'),
  series: z.array(z.object({ date: isoDate, strategy: z.number(), top20: z.number().nullable(), deposit: z.number() })),
  stats: z.object({ strategy: stats, top20: stats.nullable(), deposit: stats }),
  avgHoldings: z.number(),
  avgTurnover: z.number(),
  lastHoldings: z.record(z.string(), z.number()),
});

// ---------- Job төлөв ----------
export const sourceStatus = z.object({
  ok: z.boolean(),
  at: isoDateTime,
  changed: z.boolean().optional(),
  records: z.number().int().nonnegative().optional(),
  error: z.string().optional(),
});
export const jobStatus = z.object({
  lastRun: isoDateTime,
  lastSuccess: isoDateTime.nullable(),
  ok: z.boolean(),
  sources: z.record(z.string(), sourceStatus),
});
export const statusFile = z.object({ jobs: z.record(z.string(), jobStatus) });

export type Security = z.infer<typeof security>;
export type SecuritiesFile = z.infer<typeof securitiesFile>;
export type FxFile = z.infer<typeof fxFile>;
export type PolicyRateFile = z.infer<typeof policyRateFile>;
export type InflationFile = z.infer<typeof inflationFile>;
export type DepositRateFile = z.infer<typeof depositRateFile>;
export type GdpFile = z.infer<typeof gdpFile>;
export type Dividend = z.infer<typeof dividend>;
export type DividendsFile = z.infer<typeof dividendsFile>;
export type Disclosure = z.infer<typeof disclosure>;
export type DisclosuresFile = z.infer<typeof disclosuresFile>;
export type Quote = z.infer<typeof quote>;
export type QuotesFile = z.infer<typeof quotesFile>;
export type SectorsFile = z.infer<typeof sectorsFile>;
export type PriceBar = z.infer<typeof priceBar>;
export type PriceHistoryFile = z.infer<typeof priceHistoryFile>;
export type FinancialPeriod = z.infer<typeof financialPeriod>;
export type FinancialsFile = z.infer<typeof financialsFile>;
export type IndexFile = z.infer<typeof indexFile>;
export type MarketDay = z.infer<typeof marketDay>;
export type MarketDaysFile = z.infer<typeof marketDaysFile>;
export type StockMetricsRow = z.infer<typeof stockMetricsRow>;
export type MetricsFile = z.infer<typeof metricsFile>;
export type ReviewFile = z.infer<typeof reviewFile>;
export type ReviewSection = z.infer<typeof reviewSection>;
export type SectorMediansFile = z.infer<typeof sectorMediansFile>;
export type ScoreRow = z.infer<typeof scoreRow>;
export type ScoresFile = z.infer<typeof scoresFile>;
export type BacktestFile = z.infer<typeof backtestFile>;
export type StatusFile = z.infer<typeof statusFile>;
export type JobStatus = z.infer<typeof jobStatus>;
export type SourceStatus = z.infer<typeof sourceStatus>;
