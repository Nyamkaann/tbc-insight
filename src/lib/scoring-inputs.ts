/**
 * Тодорхой огнооны (asOf) байдлаарх scoring-ийн оролтыг бэлтгэх.
 * Зөвхөн asOf-оос өмнө нийтлэгдсэн тайлан, зарласан ногдол ашиг, хаалтын ханшийг ашиглана.
 */
import { annualDps, consecutiveYears, dpsCagr, stabilityScore } from './core/dividends';
import {
  closeOnOrBefore,
  computeMetrics,
  publishedPeriods,
  type LiquidityThresholds,
} from './core/metrics';
import type { ScoringInput } from './core/scoring';
import type { Dividend, FinancialsFile, PriceHistoryFile } from './data/schemas';

export interface StockData {
  ticker: string;
  sector: string | null;
  prices: PriceHistoryFile;
  financials: FinancialsFile | null;
  dividends: Dividend[];
}

/** FY цэвэр ашгийн хэлбэлзэл: stdev / |mean| (сүүлийн 5 жил) */
export function earningsCv(fin: FinancialsFile | null, asOf: string): number | null {
  const ni = publishedPeriods(fin?.periods ?? [], asOf)
    .filter((p) => p.period.startsWith('FY') && p.netIncome !== null)
    .slice(-5)
    .map((p) => p.netIncome!);
  if (ni.length < 3) return null;
  const mean = ni.reduce((s, v) => s + v, 0) / ni.length;
  if (mean === 0) return null;
  const sd = Math.sqrt(ni.reduce((s, v) => s + (v - mean) ** 2, 0) / (ni.length - 1));
  return sd / Math.abs(mean);
}

export function scoringInputFor(
  s: StockData,
  asOf: string,
  thresholds: LiquidityThresholds,
  holidays: readonly string[] = [],
):
  | (ScoringInput & {
      price: number | null;
      avgValue30: number | null;
      tradedDaysPct90: number | null;
    })
  | null {
  const bar = closeOnOrBefore(s.prices.bars, asOf);
  const lastClose = s.prices.lastClose && s.prices.lastClose.d <= asOf ? s.prices.lastClose : null;
  if (!bar && !lastClose) return null;
  const m = computeMetrics({
    bars: s.prices.bars,
    periods: s.financials?.periods ?? [],
    asOf,
    thresholds,
    holidays,
    lastClose,
    historyStart: s.prices.historyStart ?? null,
  });
  const price = m.price;

  const known = s.dividends.filter((d) => d.announcedAt <= asOf);
  const yearAgo = new Date(`${asOf}T00:00:00Z`);
  yearAgo.setUTCFullYear(yearAgo.getUTCFullYear() - 1);
  const ttmDps = known
    .filter((d) => d.announcedAt > yearAgo.toISOString().slice(0, 10))
    .reduce((a, d) => a + d.dps, 0);
  const annual = annualDps(known);
  const stab = annual.size
    ? stabilityScore({
        streak: consecutiveYears(annual.keys(), Number(asOf.slice(0, 4))),
        cagr: dpsCagr(annual),
        payoutCv: null,
      }).score
    : 0;

  return {
    ticker: s.ticker,
    sector: s.sector,
    price,
    earningsYield: m.eps !== null && price ? m.eps / price : null,
    bookYield: m.pb !== null && m.pb > 0 ? 1 / m.pb : null,
    roe: m.roe,
    debtToEquity: m.debtToEquity,
    earningsCv: earningsCv(s.financials, asOf),
    dividendYield: price ? ttmDps / price : null,
    dividendStability: stab,
    avgValue30: m.avgValue30,
    tradedDaysPct90: m.tradedDaysPct90,
    return6m: m.return6m,
    return12m: m.return12m,
  };
}
