/**
 * marketinfo.mn-ийн нэвтрэлтгүй хоёр endpoint-оос (`/mse/trades`, `/data/company`) бодит ханш:
 * - quotes.json: хувьцаа бүрийн сүүлийн ханш, өөрчлөлт, тухайн өдрийн арилжаа
 * - data/prices/daily/{ticker}.json: арилжаа хийгдсэн өдөр бүрийн OHLCV-г хуримтлуулна
 * Ханшийн түүхийн endpoint нэвтрэлт шаарддаг (401) тул түүхийг өдөр бүр өөрсдөө хуримтлуулна.
 */
import type { PriceHistoryFile, Quote, QuotesFile } from '../../../src/lib/data/schemas';
import { baseTicker, type MiCompany, type MiTrade } from './compare';

export const MI_SOURCE = 'Marketinfo.mn (MSE арилжаа)';
export const MI_URL = 'https://marketinfo.mn';

export interface MiTradeFull extends MiTrade {
  openingPrice?: number | null;
  highPrice?: number | null;
  lowPrice?: number | null;
  lastTradedPrice?: number | null;
}
export interface MiCompanyFull extends MiCompany {
  preClosePrice?: number | null;
}

const ubDate = (iso: string) =>
  new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10);
const pos = (n: number | null | undefined): n is number => typeof n === 'number' && n > 0;

/** Тухайн өдрийн энгийн хувьцааны арилжаа (ширхэг > 0) ticker-ээр */
export function tradesByTicker(trades: MiTradeFull[]): Map<string, MiTradeFull> {
  const out = new Map<string, MiTradeFull>();
  for (const t of trades) {
    if ((t.securityType ?? 'CS') !== 'CS' || (t.mdSubOrderBookType ?? 'Regular') !== 'Regular')
      continue;
    if (!((t.volume ?? 0) > 0) || !pos(t.closingPrice ?? t.lastTradedPrice)) continue;
    out.set(baseTicker(t.symbol), t);
  }
  return out;
}

export function buildQuotes(
  trades: MiTradeFull[],
  companies: MiCompanyFull[],
  tickers: ReadonlySet<string>,
  fetchedAt: string,
): QuotesFile {
  const traded = tradesByTicker(trades);
  const quotes: Quote[] = [];
  for (const c of companies) {
    const ticker = c.symbol.trim();
    if (!tickers.has(ticker)) continue;
    const t = traded.get(ticker);
    const price = t ? (t.closingPrice ?? t.lastTradedPrice)! : c.closePrice;
    if (!pos(price)) continue;
    const prev = t?.previousClose ?? c.preClosePrice ?? null;
    const prevClose = pos(prev) ? prev : null;
    // Сүүлийн арилжаанд оролцоогүй хувьцааны "өөрчлөлт" нь хэдэн жилийн өмнөх хоёр ханшийн зөрүү байж болно
    // (жишээ: 2006 оноос хойш арилжаагүй HBT +308%) → өөрчлөлтийг зөвхөн арилжаалагдсан хувьцаанд
    const moved = t && prevClose;
    quotes.push({
      ticker,
      price,
      prevClose,
      change: moved ? price - prevClose : null,
      changePct: moved ? price / prevClose - 1 : null,
      volume: t?.volume ?? 0,
      value: t?.turnover ?? 0,
    });
  }
  const times = trades.map((t) => t.mdEntryTime).filter((t): t is string => !!t);
  const asOf = times.length
    ? new Date(times.reduce((a, b) => (a > b ? a : b))).toISOString()
    : fetchedAt;
  return { source: MI_SOURCE, sourceUrl: MI_URL, fetchedAt, asOf, quotes };
}

/**
 * Өдрийн бар нэмж, сүүлийн хаалтыг шинэчилнэ. Жишээ (sample) түүхийг бодит өгөгдөлтэй холихгүйн тулд
 * хаяж, historyStart-ийг эхний бодит өдрөөр тавина.
 */
export function updateHistory(
  existing: PriceHistoryFile | null,
  ticker: string,
  trade: MiTradeFull | undefined,
  company: MiCompanyFull | undefined,
  fetchedAt: string,
): PriceHistoryFile | null {
  const real = existing && existing.sample !== true ? existing : null;
  let bars = real?.bars ?? [];
  const date = trade?.mdEntryTime ? ubDate(trade.mdEntryTime) : null;
  const close = trade ? (trade.closingPrice ?? trade.lastTradedPrice) : null;
  if (trade && date && pos(close)) {
    const o = pos(trade.openingPrice) ? trade.openingPrice : close;
    const h = Math.max(pos(trade.highPrice) ? trade.highPrice : close, o, close);
    const l = Math.min(pos(trade.lowPrice) ? trade.lowPrice : close, o, close);
    const bar = {
      d: date,
      o,
      h,
      l,
      c: close,
      v: trade.volume ?? 0,
      val: trade.turnover ?? 0,
      ...(pos(trade.previousClose) && { pc: trade.previousClose }),
    };
    bars = [...bars.filter((b) => b.d !== date), bar].sort((a, b) => (a.d < b.d ? -1 : 1));
  }
  const capDate = company?.closeDate?.slice(0, 10);
  const lastClose =
    date && pos(close) && (!capDate || date >= capDate)
      ? { d: date, c: close, ...(pos(trade?.previousClose) && { prev: trade.previousClose }) }
      : capDate && pos(company?.closePrice)
        ? { d: capDate, c: company.closePrice }
        : real?.lastClose;
  if (!bars.length && !lastClose) return null;
  // Цуглуулж эхэлсэн өдөр (сүүлийн хаалтын огноо биш: олон жил арилжаагүй хувьцааных 2006 он байж болно)
  const today = fetchedAt.slice(0, 10);
  const historyStart = real?.historyStart ?? (bars[0] && bars[0].d < today ? bars[0].d : today);
  return {
    source: MI_SOURCE,
    sourceUrl: MI_URL,
    fetchedAt,
    ticker,
    historyStart,
    ...(lastClose && { lastClose }),
    bars,
  };
}
