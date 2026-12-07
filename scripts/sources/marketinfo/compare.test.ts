import { describe, expect, it } from 'vitest';
import type { TradingReport } from '../mse/trading-report';
import { baseTicker, compareDay, summarizeMarketinfo, type MiTrade } from './compare';

const t = (symbol: string, prev: number, close: number, volume = 10, turnover = 1000): MiTrade => ({
  symbol: `${symbol}-O-0000`,
  securityType: 'CS',
  mdSubOrderBookType: 'Regular',
  previousClose: prev,
  closingPrice: close,
  volume,
  turnover,
  mdEntryTime: '2026-12-07T12:59:59+08:00',
});

const trades = [
  t('AAA', 100, 110),
  t('BBB', 100, 95),
  t('CCC', 100, 100),
  t('DDD', 100, 120, 0, 0), // арилжаалагдаагүй
];
const companies = [
  { symbol: 'AAA', closeDate: '2026-12-07T00:00:00', marketCap: 600 },
  { symbol: 'BBB', closeDate: '2026-12-07T00:00:00', marketCap: 400 },
];

const report = (o: Partial<TradingReport> = {}): TradingReport => ({
  date: '2026-12-07',
  publishedAt: '2026-12-07',
  totalTurnover: 1,
  equity: { companies: 3, turnover: 3000, volume: 30, advancers: 1, decliners: 1, unchanged: 1 },
  top20: null,
  mseAll: null,
  marketCap: 1000,
  gainers: [{ ticker: 'AAA', changePct: 0.1 }],
  losers: [{ ticker: 'BBB', changePct: -0.05 }],
  ...o,
});

describe('marketinfo summary', () => {
  it('strips the board suffix', () => {
    expect(baseTicker('ADL-O-0000')).toBe('ADL');
  });

  it('aggregates only traded regular shares, dated in Ulaanbaatar time', () => {
    const s = summarizeMarketinfo(trades, companies);
    expect(s).toMatchObject({
      date: '2026-12-07',
      companies: 3,
      turnover: 3000,
      volume: 30,
      advancers: 1,
      decliners: 1,
      unchanged: 1,
      marketCap: 1000,
      marketCapDate: '2026-12-07',
    });
    expect(s.movers.map((m) => m.ticker)).toEqual(['AAA', 'CCC', 'BBB']);
  });
});

describe('compareDay', () => {
  const mi = summarizeMarketinfo(trades, companies);
  it('passes when both sources agree', () => {
    expect(compareDay(report(), mi).every((c) => c.ok)).toBe(true);
  });
  it('flags a breadth or mover mismatch', () => {
    const bad = compareDay(
      report({
        equity: { ...report().equity, advancers: 2 },
        gainers: [{ ticker: 'AAA', changePct: 0.12 }],
      }),
      mi,
    ).filter((c) => !c.ok);
    expect(bad.map((c) => c.field)).toEqual(['Өссөн', 'AAA ханшийн өөрчлөлт']);
  });
  it('skips market cap when marketinfo is from another day', () => {
    const other = { ...mi, marketCapDate: '2026-12-04' };
    expect(compareDay(report(), other).some((c) => c.field.startsWith('Зах зээлийн'))).toBe(false);
  });
});
