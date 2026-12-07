/**
 * Санхүүгийн үзүүлэлтүүд: pure функцууд. Томьёо бүр /methodology хуудсанд тайлбартай.
 * Look-ahead bias: тайланг зөвхөн `publishedAt <= asOf` үед ашиглана.
 * Хувь/харьцааг бутархайгаар буцаана (0.15 = 15%). Тооцох боломжгүй бол null.
 */
import type { FinancialPeriod, PriceBar } from '../data/schemas';

const DAY = 86_400_000;
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoAdd = (iso: string, days: number) =>
  new Date(toTime(iso) + days * DAY).toISOString().slice(0, 10);

export function safeDiv(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a === null || a === undefined || b === null || b === undefined || b === 0) return null;
  const v = a / b;
  return Number.isFinite(v) ? v : null;
}

export function median(values: ReadonlyArray<number | null | undefined>): number | null {
  const xs = values
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (xs.length === 0) return null;
  const mid = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[mid]! : (xs[mid - 1]! + xs[mid]!) / 2;
}

// ---------------- Тайлан ----------------

/** asOf-ийн байдлаар нийтлэгдсэн тайлангууд (periodEnd-ээр эрэмбэлсэн) */
export function publishedPeriods(
  periods: readonly FinancialPeriod[],
  asOf: string,
): FinancialPeriod[] {
  return periods
    .filter((p) => p.publishedAt <= asOf)
    .sort((a, b) => a.periodEnd.localeCompare(b.periodEnd));
}

export interface TtmResult {
  revenue: number | null;
  netIncome: number | null;
  /** Ашигласан үеүүдийн тайлбар: "FY2025" эсвэл "FY2025 + 2026H1 − 2025H1" */
  basis: string;
  /** Хамгийн сүүлийн ашигласан тайлангийн нийтлэгдсэн огноо */
  publishedAt: string;
  periodEnd: string;
}

/**
 * Сүүлийн 12 сар (TTM). Боломжтой бол FY(Y) + H1(Y+1) − H1(Y), эс бөгөөс сүүлийн FY.
 */
export function ttm(periods: readonly FinancialPeriod[], asOf: string): TtmResult | null {
  const pub = publishedPeriods(periods, asOf);
  const fy = [...pub].reverse().find((p) => p.period.startsWith('FY'));
  if (!fy) return null;
  const y = Number(fy.period.slice(2));
  const h1Next = pub.find((p) => p.period === `${y + 1}H1`);
  const h1Prev = pub.find((p) => p.period === `${y}H1`);
  if (h1Next && h1Prev) {
    const combine = (k: 'revenue' | 'netIncome') =>
      fy[k] !== null && h1Next[k] !== null && h1Prev[k] !== null
        ? fy[k]! + h1Next[k]! - h1Prev[k]!
        : null;
    return {
      revenue: combine('revenue'),
      netIncome: combine('netIncome'),
      basis: `${fy.period} + ${h1Next.period} − ${h1Prev.period}`,
      publishedAt: h1Next.publishedAt,
      periodEnd: h1Next.periodEnd,
    };
  }
  return {
    revenue: fy.revenue,
    netIncome: fy.netIncome,
    basis: fy.period,
    publishedAt: fy.publishedAt,
    periodEnd: fy.periodEnd,
  };
}

/** Хамгийн сүүлийн баланс (FY эсвэл H1) */
export function latestBalance(
  periods: readonly FinancialPeriod[],
  asOf: string,
): FinancialPeriod | null {
  return publishedPeriods(periods, asOf).at(-1) ?? null;
}

/** Сүүлийн бүтэн жилийн DPS (FY тайлангийн dps) */
export function annualDps(periods: readonly FinancialPeriod[], asOf: string): number | null {
  const fy = [...publishedPeriods(periods, asOf)].reverse().find((p) => p.period.startsWith('FY'));
  return fy?.dps ?? null;
}

/** EPS-ийн жилийн өсөлт: сүүлийн хоёр FY. Өмнөх EPS ≤ 0 бол утгагүй тул null */
export function epsGrowth(periods: readonly FinancialPeriod[], asOf: string): number | null {
  const fys = publishedPeriods(periods, asOf).filter((p) => p.period.startsWith('FY'));
  const [prev, last] = fys.slice(-2);
  if (!prev || !last) return null;
  const e0 = safeDiv(prev.netIncome, prev.sharesOutstanding);
  const e1 = safeDiv(last.netIncome, last.sharesOutstanding);
  if (e0 === null || e1 === null || e0 <= 0) return null;
  return e1 / e0 - 1;
}

// ---------------- Ханш ----------------

/** asOf-оос өмнөх (эсвэл тэр өдрийн) сүүлийн хаалт */
export function closeOnOrBefore(bars: readonly PriceBar[], date: string): PriceBar | null {
  let lo = 0;
  let hi = bars.length - 1;
  let ans: PriceBar | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.d <= date) {
      ans = bars[mid]!;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** asOf хүртэлх сүүлийн n ажлын өдөр (баярыг хасна) */
export function lastNTradingDays(
  asOf: string,
  n: number,
  holidays: readonly string[] = [],
): string[] {
  const out: string[] = [];
  const hs = new Set(holidays);
  for (let t = toTime(asOf); out.length < n; t -= DAY) {
    const d = new Date(t);
    const wd = d.getUTCDay();
    const iso = d.toISOString().slice(0, 10);
    if (wd !== 0 && wd !== 6 && !hs.has(iso)) out.push(iso);
  }
  return out.reverse();
}

export interface LiquidityStats {
  /** Арилжааны өдрийн дундаж дүн (арилжаагүй өдрийг 0-ээр тооцно) ₮ */
  avgValue: number;
  /** Арилжаа хийгдсэн өдрийн хувь */
  tradedDaysPct: number;
}

export function liquidity(
  bars: readonly PriceBar[],
  asOf: string,
  n: number,
  holidays: readonly string[] = [],
): LiquidityStats {
  const window = new Set(lastNTradingDays(asOf, n, holidays));
  let total = 0;
  let traded = 0;
  for (const b of bars) {
    if (window.has(b.d) && b.v > 0) {
      total += b.val;
      traded++;
    }
  }
  return { avgValue: total / n, tradedDaysPct: traded / n };
}

/** 52 долоо хоногийн дээд/доод (өдрийн high/low) */
export function range52w(
  bars: readonly PriceBar[],
  asOf: string,
): { high: number; low: number } | null {
  const from = isoAdd(asOf, -365);
  let high = -Infinity;
  let low = Infinity;
  for (const b of bars) {
    if (b.d > from && b.d <= asOf) {
      high = Math.max(high, b.h);
      low = Math.min(low, b.l);
    }
  }
  return Number.isFinite(high) ? { high, low } : null;
}

/** n сарын өгөөж (хаалтаас хаалт) */
export function periodReturn(
  bars: readonly PriceBar[],
  asOf: string,
  months: number,
): number | null {
  const end = closeOnOrBefore(bars, asOf);
  const d = new Date(toTime(asOf));
  d.setUTCMonth(d.getUTCMonth() - months);
  const start = closeOnOrBefore(bars, d.toISOString().slice(0, 10));
  if (!end || !start || start.d === end.d) return null;
  return end.c / start.c - 1;
}

/** Эхлэх цэг = 100 болгох (харьцуулалтын chart) */
export function normalizeTo100<T extends { value: number }>(series: readonly T[]): T[] {
  const first = series.find((p) => p.value > 0)?.value;
  if (!first) return [];
  return series.map((p) => ({ ...p, value: (p.value / first) * 100 }));
}

// ---------------- Нэгтгэл ----------------

export interface LiquidityThresholds {
  /** 30 өдрийн дундаж арилжааны дүн ₮ */
  minAvgValue30: number;
  /** 90 өдөрт арилжаа хийгдсэн өдрийн хувь */
  minTradedDaysPct90: number;
}

export interface StockMetrics {
  price: number | null;
  priceDate: string | null;
  change1d: number | null;
  marketCap: number | null;
  eps: number | null;
  epsGrowth: number | null;
  pe: number | null;
  /** EPS ≤ 0 тул P/E тооцоогүй */
  negativeEarnings: boolean;
  pb: number | null;
  roe: number | null;
  roa: number | null;
  netMargin: number | null;
  debtToEquity: number | null;
  dps: number | null;
  dividendYield: number | null;
  payoutRatio: number | null;
  avgValue30: number | null;
  avgValue90: number | null;
  tradedDaysPct90: number | null;
  high52: number | null;
  low52: number | null;
  return6m: number | null;
  return12m: number | null;
  illiquid: boolean;
  /** Тайлангийн суурь (tooltip-д харуулна) */
  basis: {
    ttm: string | null;
    balance: string | null;
    publishedAt: string | null;
    periodEnd: string | null;
  };
}

export function computeMetrics(input: {
  bars: readonly PriceBar[];
  periods: readonly FinancialPeriod[];
  asOf: string;
  thresholds: LiquidityThresholds;
  holidays?: readonly string[];
  /** Эх сурвалжийн сүүлийн хаалтын ханш (сүүлийн бараас шинэ бол ханш болгон авна) */
  lastClose?: { d: string; c: number; prev?: number } | null;
  /** Бодит ханшийн түүх эхэлсэн огноо: цонх үүнээс өмнө эхэлбэл хөрвөх чадвар, 52 долоо хоног, өгөөжийг тооцохгүй */
  historyStart?: string | null;
}): StockMetrics {
  const { bars, periods, asOf, thresholds, holidays = [], historyStart = null } = input;
  const bar = closeOnOrBefore(bars, asOf);
  const lc = input.lastClose && input.lastClose.d <= asOf ? input.lastClose : null;
  const last = lc && (!bar || lc.d > bar.d) ? { d: lc.d, c: lc.c } : bar;
  const prevBar = last ? closeOnOrBefore(bars, isoAdd(last.d, -1)) : null;
  const prevClose = prevBar?.c ?? (lc && last?.d === lc.d ? (lc.prev ?? null) : null);
  const price = last?.c ?? null;
  /** цонх [asOf − days, asOf] бүхэлдээ бодит түүхэнд багтаж байна уу */
  const covered = (days: number) => !historyStart || historyStart <= isoAdd(asOf, -days);
  /** Сүүлийн арилжаа цонхноос өмнө бол цонхонд арилжаа 0 гэдэг нь түүхгүй ч тодорхой */
  const dormant = (days: number) => !!last && last.d < isoAdd(asOf, -days);

  const t = ttm(periods, asOf);
  const bal = latestBalance(periods, asOf);
  const shares = bal?.sharesOutstanding ?? null;
  const eps = safeDiv(t?.netIncome, shares);
  const bvps = safeDiv(bal?.totalEquity, shares);
  const dps = annualDps(periods, asOf);
  const none = { avgValue: 0, tradedDaysPct: 0 };
  const l30 = dormant(45)
    ? none
    : bars.length && covered(45)
      ? liquidity(bars, asOf, 30, holidays)
      : null;
  const l90 = dormant(130)
    ? none
    : bars.length && covered(130)
      ? liquidity(bars, asOf, 90, holidays)
      : null;
  const r52 = covered(365) ? range52w(bars, asOf) : null;
  const equity = bal?.totalEquity ?? null;

  // түүх хангалтгүй (historyStart шинэ) бол хөрвөх чадварыг "тодорхойгүй" гэж үзээд сул гэж тэмдэглэхгүй
  const unknownLiquidity = !covered(130) && !dormant(130);
  const illiquid =
    !unknownLiquidity &&
    (!l30 ||
      !l90 ||
      l30.avgValue < thresholds.minAvgValue30 ||
      l90.tradedDaysPct < thresholds.minTradedDaysPct90);

  return {
    price,
    priceDate: last?.d ?? null,
    change1d: last && prevClose ? last.c / prevClose - 1 : null,
    marketCap: price !== null && shares !== null ? price * shares : null,
    eps,
    epsGrowth: epsGrowth(periods, asOf),
    pe: eps !== null && eps > 0 && price !== null ? price / eps : null,
    negativeEarnings: eps !== null && eps <= 0,
    pb: bvps !== null && bvps > 0 && price !== null ? price / bvps : null,
    roe: equity !== null && equity > 0 ? safeDiv(t?.netIncome, equity) : null,
    roa: safeDiv(t?.netIncome, bal?.totalAssets),
    netMargin: safeDiv(t?.netIncome, t?.revenue),
    debtToEquity: equity !== null && equity > 0 ? safeDiv(bal?.totalDebt, equity) : null,
    dps,
    dividendYield: dps !== null && price ? dps / price : null,
    payoutRatio: dps !== null && eps !== null && eps > 0 ? dps / eps : null,
    avgValue30: l30?.avgValue ?? null,
    avgValue90: l90?.avgValue ?? null,
    tradedDaysPct90: l90?.tradedDaysPct ?? null,
    high52: r52?.high ?? null,
    low52: r52?.low ?? null,
    return6m: covered(186) ? periodReturn(bars, asOf, 6) : null,
    return12m: covered(366) ? periodReturn(bars, asOf, 12) : null,
    illiquid,
    basis: {
      ttm: t?.basis ?? null,
      balance: bal?.period ?? null,
      publishedAt: t?.publishedAt ?? null,
      periodEnd: t?.periodEnd ?? null,
    },
  };
}

/** Харьцуулалтад хамгийн сайн утгын индекс(үүд). null-ийг алгасна */
export function bestIndices(
  values: ReadonlyArray<number | null>,
  higherIsBetter: boolean,
): number[] {
  const valid = values
    .map((v, i) => [v, i] as const)
    .filter((x): x is readonly [number, number] => x[0] !== null);
  if (valid.length < 2) return [];
  const target = higherIsBetter
    ? Math.max(...valid.map(([v]) => v))
    : Math.min(...valid.map(([v]) => v));
  return valid.filter(([v]) => v === target).map(([, i]) => i);
}
