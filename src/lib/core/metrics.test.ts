import { describe, expect, it } from 'vitest';
import type { FinancialPeriod, PriceBar } from '../data/schemas';
import {
  annualDps,
  bestIndices,
  closeOnOrBefore,
  computeMetrics,
  epsGrowth,
  lastNTradingDays,
  latestBalance,
  liquidity,
  median,
  normalizeTo100,
  periodReturn,
  publishedPeriods,
  range52w,
  safeDiv,
  ttm,
} from './metrics';

const P = (
  o: Partial<FinancialPeriod> & Pick<FinancialPeriod, 'period' | 'periodEnd' | 'publishedAt'>,
): FinancialPeriod => ({
  revenue: 1000,
  netIncome: 100,
  totalAssets: 2000,
  totalEquity: 800,
  totalDebt: 400,
  sharesOutstanding: 100,
  dps: 0.5,
  ...o,
});

const periods: FinancialPeriod[] = [
  P({
    period: 'FY2024',
    periodEnd: '2024-12-31',
    publishedAt: '2025-02-15',
    netIncome: 80,
    revenue: 900,
  }),
  P({
    period: '2025H1',
    periodEnd: '2025-06-30',
    publishedAt: '2025-07-20',
    netIncome: 50,
    revenue: 500,
    dps: null,
  }),
  P({
    period: 'FY2025',
    periodEnd: '2025-12-31',
    publishedAt: '2026-02-15',
    netIncome: 100,
    revenue: 1000,
    dps: 0.6,
  }),
  P({
    period: '2026H1',
    periodEnd: '2026-06-30',
    publishedAt: '2026-07-20',
    netIncome: 70,
    revenue: 600,
    totalEquity: 850,
    dps: null,
  }),
];

const bar = (d: string, c: number, v = 100): PriceBar => ({
  d,
  o: c,
  h: c * 1.01,
  l: c * 0.99,
  c,
  v,
  val: v * c,
});

describe('helpers', () => {
  it('safeDiv and median', () => {
    expect(safeDiv(1, 2)).toBe(0.5);
    expect(safeDiv(1, 0)).toBeNull();
    expect(safeDiv(null, 2)).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, null, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('look-ahead safe report selection', () => {
  it('ignores reports not yet published', () => {
    expect(publishedPeriods(periods, '2026-02-14').map((p) => p.period)).toEqual([
      'FY2024',
      '2025H1',
    ]);
    expect(latestBalance(periods, '2026-03-01')?.period).toBe('FY2025');
    expect(annualDps(periods, '2026-02-14')).toBe(0.5);
    expect(annualDps(periods, '2026-02-15')).toBe(0.6);
    expect(latestBalance(periods, '2025-01-01')).toBeNull();
  });

  it('computes TTM with half-year roll-forward', () => {
    expect(ttm(periods, '2026-03-01')).toMatchObject({ netIncome: 100, basis: 'FY2025' });
    expect(ttm(periods, '2026-08-01')).toEqual({
      revenue: 1000 + 600 - 500,
      netIncome: 100 + 70 - 50,
      basis: 'FY2025 + 2026H1 − 2025H1',
      publishedAt: '2026-07-20',
      periodEnd: '2026-06-30',
    });
    expect(ttm(periods, '2025-01-01')).toBeNull();
  });

  it('computes EPS growth, skipping non-positive base', () => {
    expect(epsGrowth(periods, '2026-03-01')).toBeCloseTo(0.25);
    expect(epsGrowth(periods, '2025-03-01')).toBeNull();
    const neg = [
      P({ period: 'FY2024', periodEnd: '2024-12-31', publishedAt: '2025-02-01', netIncome: -10 }),
      periods[2]!,
    ];
    expect(epsGrowth(neg, '2026-03-01')).toBeNull();
  });
});

describe('price helpers', () => {
  const bars = [
    bar('2026-01-05', 100),
    bar('2026-03-02', 110),
    bar('2026-06-01', 120),
    bar('2026-12-01', 150),
  ];

  it('finds the close on or before a date', () => {
    expect(closeOnOrBefore(bars, '2026-03-01')?.c).toBe(100);
    expect(closeOnOrBefore(bars, '2026-03-02')?.c).toBe(110);
    expect(closeOnOrBefore(bars, '2025-12-31')).toBeNull();
  });

  it('computes period returns', () => {
    expect(periodReturn(bars, '2026-12-04', 6)).toBeCloseTo(150 / 120 - 1);
    expect(periodReturn(bars, '2026-12-04', 24)).toBeNull();
  });

  it('computes 52-week range', () => {
    expect(range52w(bars, '2026-12-04')).toEqual({ high: 150 * 1.01, low: 99 });
    expect(range52w(bars, '2020-01-01')).toBeNull();
  });

  it('normalizes to 100', () => {
    expect(normalizeTo100([{ value: 50 }, { value: 75 }]).map((p) => p.value)).toEqual([100, 150]);
    expect(normalizeTo100([])).toEqual([]);
  });
});

describe('liquidity', () => {
  it('lists trading days skipping weekends and holidays', () => {
    expect(lastNTradingDays('2026-12-07', 3, ['2026-12-03'])).toEqual([
      '2026-12-02',
      '2026-12-04',
      '2026-12-07',
    ]);
  });

  it('averages value over the window including non-trading days', () => {
    const bars = [bar('2026-12-03', 100, 10), bar('2026-12-04', 100, 30)];
    const l = liquidity(bars, '2026-12-04', 4);
    expect(l.avgValue).toBe((1000 + 3000) / 4);
    expect(l.tradedDaysPct).toBe(0.5);
  });
});

describe('computeMetrics', () => {
  const days = lastNTradingDays('2026-12-04', 260);
  const bars = days.map((d, i) => bar(d, 10 + i * 0.01, 1_000_000));

  it('computes valuation, quality and liquidity metrics', () => {
    const m = computeMetrics({
      bars,
      periods,
      asOf: '2026-12-04',
      thresholds: { minAvgValue30: 1e6, minTradedDaysPct90: 0.5 },
    });
    const price = bars.at(-1)!.c;
    expect(m.price).toBe(price);
    expect(m.eps).toBeCloseTo(120 / 100);
    expect(m.pe).toBeCloseTo(price / 1.2);
    expect(m.pb).toBeCloseTo(price / 8.5);
    expect(m.roe).toBeCloseTo(120 / 850);
    expect(m.netMargin).toBeCloseTo(120 / 1100);
    expect(m.debtToEquity).toBeCloseTo(400 / 850);
    expect(m.dividendYield).toBeCloseTo(0.6 / price);
    expect(m.payoutRatio).toBeCloseTo(0.6 / 1.2);
    expect(m.marketCap).toBeCloseTo(price * 100);
    expect(m.tradedDaysPct90).toBe(1);
    expect(m.illiquid).toBe(false);
    expect(m.negativeEarnings).toBe(false);
    expect(m.change1d).toBeCloseTo(price / (price - 0.01) - 1);
    expect(m.basis).toEqual({
      ttm: 'FY2025 + 2026H1 − 2025H1',
      balance: '2026H1',
      publishedAt: '2026-07-20',
      periodEnd: '2026-06-30',
    });
  });

  it('flags negative earnings and illiquidity, handles no data', () => {
    const loss = periods.map((p) => ({ ...p, netIncome: -50 }));
    const sparse = bars.filter((_, i) => i % 5 === 0);
    const m = computeMetrics({
      bars: sparse,
      periods: loss,
      asOf: '2026-12-04',
      thresholds: { minAvgValue30: 1e9, minTradedDaysPct90: 0.5 },
    });
    expect(m.pe).toBeNull();
    expect(m.negativeEarnings).toBe(true);
    expect(m.payoutRatio).toBeNull();
    expect(m.illiquid).toBe(true);

    const empty = computeMetrics({
      bars: [],
      periods: [],
      asOf: '2026-12-04',
      thresholds: { minAvgValue30: 0, minTradedDaysPct90: 0 },
    });
    expect(empty.price).toBeNull();
    expect(empty.marketCap).toBeNull();
    expect(empty.illiquid).toBe(true);
    expect(empty.basis.ttm).toBeNull();
  });

  it('uses the last close and leaves history-based figures unknown on a fresh real series', () => {
    const m = computeMetrics({
      bars: [{ d: '2026-12-01', o: 90, h: 95, l: 88, c: 92, v: 10, val: 920 }],
      periods,
      asOf: '2026-12-04',
      thresholds: { minAvgValue30: 1e9, minTradedDaysPct90: 0.5 },
      lastClose: { d: '2026-12-04', c: 100 },
      historyStart: '2026-12-01',
    });
    expect(m.price).toBe(100);
    expect(m.priceDate).toBe('2026-12-04');
    expect(m.illiquid).toBe(false);
    expect(m.avgValue30).toBeNull();
    expect(m.high52).toBeNull();
    expect(m.return6m).toBeNull();
  });
});

describe('bestIndices', () => {
  it('finds best values honoring direction and ties', () => {
    expect(bestIndices([5, 3, 8], true)).toEqual([2]);
    expect(bestIndices([5, 3, 8], false)).toEqual([1]);
    expect(bestIndices([5, null, 5], true)).toEqual([0, 2]);
    expect(bestIndices([5, null], true)).toEqual([]);
  });
});
