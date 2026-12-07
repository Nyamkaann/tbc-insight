import { describe, expect, it } from 'vitest';
import type { PriceHistoryFile } from '../../../src/lib/data/schemas';
import { buildQuotes, updateHistory, type MiTradeFull } from './prices';

const trade = (
  symbol: string,
  prev: number,
  o: number,
  h: number,
  l: number,
  c: number,
): MiTradeFull => ({
  symbol: `${symbol}-O-0000`,
  securityType: 'CS',
  mdSubOrderBookType: 'Regular',
  previousClose: prev,
  openingPrice: o,
  highPrice: h,
  lowPrice: l,
  closingPrice: c,
  volume: 100,
  turnover: 100 * c,
  mdEntryTime: '2026-12-07T12:59:59+08:00',
});
const companies = [
  { symbol: 'APU', closeDate: '2026-12-07T00:00:00', closePrice: 900, preClosePrice: 880 },
  { symbol: 'TDB', closeDate: '2026-12-04T00:00:00', closePrice: 400, preClosePrice: 400 },
  { symbol: 'XXX', closeDate: '2026-12-07T00:00:00', closePrice: 10, preClosePrice: 10 },
];
const at = '2026-12-07T06:00:00.000Z';

describe('buildQuotes', () => {
  it('uses the trade when the stock traded, else the last close, only for known tickers', () => {
    const q = buildQuotes(
      [trade('APU', 880, 885, 905, 880, 900)],
      companies,
      new Set(['APU', 'TDB']),
      at,
    );
    expect(q.sample).toBeUndefined();
    expect(q.asOf).toBe('2026-12-07T04:59:59.000Z');
    expect(q.quotes).toEqual([
      {
        ticker: 'APU',
        price: 900,
        prevClose: 880,
        change: 20,
        changePct: 900 / 880 - 1,
        volume: 100,
        value: 90000,
      },
      {
        ticker: 'TDB',
        price: 400,
        prevClose: 400,
        change: null,
        changePct: null,
        volume: 0,
        value: 0,
      },
    ]);
  });
});

describe('updateHistory', () => {
  const sample: PriceHistoryFile = {
    source: 'ЖИШЭЭ',
    sourceUrl: 'https://example.com',
    fetchedAt: at,
    sample: true,
    ticker: 'APU',
    bars: [{ d: '2026-12-04', o: 1, h: 1, l: 1, c: 1, v: 1, val: 1 }],
  };

  it('drops sample history and starts the real series', () => {
    const h = updateHistory(
      sample,
      'APU',
      trade('APU', 880, 885, 905, 880, 900),
      companies[0],
      at,
    )!;
    expect(h.sample).toBeUndefined();
    expect(h.historyStart).toBe('2026-12-07');
    expect(h.lastClose).toEqual({ d: '2026-12-07', c: 900, prev: 880 });
    expect(h.bars).toEqual([
      { d: '2026-12-07', o: 885, h: 905, l: 880, c: 900, v: 100, val: 90000, pc: 880 },
    ]);
  });

  it('keeps real history, replaces the same day, and tracks the last close without a trade', () => {
    const first = updateHistory(
      null,
      'APU',
      trade('APU', 880, 885, 905, 880, 900),
      companies[0],
      at,
    )!;
    const again = updateHistory(
      first,
      'APU',
      trade('APU', 880, 885, 910, 870, 905),
      companies[0],
      at,
    )!;
    expect(again.bars).toHaveLength(1);
    expect(again.bars[0]!.c).toBe(905);
    const idle = updateHistory(null, 'TDB', undefined, companies[1], at)!;
    expect(idle.bars).toEqual([]);
    expect(idle.lastClose).toEqual({ d: '2026-12-04', c: 400 });
    expect(idle.historyStart).toBe('2026-12-07'); // цуглуулж эхэлсэн өдөр, сүүлийн арилжаа биш
  });
});
