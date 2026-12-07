import { describe, expect, it } from 'vitest';
import { allocateShares, buildPortfolio, capWeights, type Candidate } from './portfolio';

const C = (
  ticker: string,
  sector: string,
  score: number,
  o: Partial<Candidate> = {},
): Candidate => ({
  ticker,
  name: ticker,
  sector,
  price: 1000,
  avgValue30: 5e7,
  tradedDaysPct90: 0.9,
  factors: { value: score, quality: score, dividend: score, liquidity: score, momentum: score },
  ...o,
});
const constraints = { maxWeight: 0.2, maxSectorWeight: 0.4, minStocks: 5, maxStocks: 10 };
const req = {
  weights: { value: 1, quality: 1, dividend: 1, liquidity: 1, momentum: 1 },
  liquidity: { minAvgValue30: 1e7, minTradedDaysPct90: 0.5 },
  constraints,
};

describe('capWeights', () => {
  it('caps single names and redistributes', () => {
    const w = capWeights(
      [
        { id: 'a', group: 'x', raw: 90 },
        { id: 'b', group: 'y', raw: 10 },
        { id: 'c', group: 'z', raw: 10 },
        { id: 'd', group: 'u', raw: 10 },
        { id: 'e', group: 'v', raw: 10 },
        { id: 'f', group: 'w', raw: 10 },
      ],
      0.2,
      0.4,
    );
    expect(w.get('a')).toBeCloseTo(0.2);
    expect([...w.values()].reduce((s, v) => s + v, 0)).toBeCloseTo(1);
    expect(Math.max(...w.values())).toBeLessThanOrEqual(0.2 + 1e-9);
  });

  it('caps sector weight', () => {
    const items = [
      { id: 'a', group: 'bank', raw: 50 },
      { id: 'b', group: 'bank', raw: 50 },
      { id: 'c', group: 'bank', raw: 50 },
      { id: 'd', group: 'food', raw: 10 },
      { id: 'e', group: 'mine', raw: 10 },
      { id: 'f', group: 'tele', raw: 10 },
    ];
    const w = capWeights(items, 0.25, 0.4);
    const bank = ['a', 'b', 'c'].reduce((s, id) => s + w.get(id)!, 0);
    expect(bank).toBeCloseTo(0.4);
    expect([...w.values()].reduce((s, v) => s + v, 0)).toBeCloseTo(1);
  });

  it('uses equal weights when all scores are zero', () => {
    const w = capWeights(
      [
        { id: 'a', group: 'x', raw: 0 },
        { id: 'b', group: 'y', raw: 0 },
      ],
      1,
      1,
    );
    expect(w.get('a')).toBe(0.5);
  });
});

describe('buildPortfolio', () => {
  const pool = [
    C('B1', 'Банк', 90),
    C('B2', 'Банк', 85),
    C('B3', 'Банк', 80),
    C('B4', 'Банк', 79),
    C('B5', 'Банк', 78),
    C('F1', 'Хүнс', 70),
    C('M1', 'Уул', 60),
    C('T1', 'Холбоо', 50),
    C('ILL', 'Хүнс', 99, { avgValue30: 1000 }),
    C('NOP', 'Хүнс', 99, { price: null }),
  ];

  it('respects liquidity, per-sector and weight constraints', () => {
    const r = buildPortfolio(pool, req);
    const tickers = r.picks.map((p) => p.ticker);
    expect(tickers).not.toContain('ILL');
    expect(tickers).not.toContain('NOP');
    expect(r.picks.filter((p) => p.sector === 'Банк')).toHaveLength(4);
    expect(r.picks.length).toBeGreaterThanOrEqual(5);
    expect(r.picks.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1);
    expect(Math.max(...r.picks.map((p) => p.weight))).toBeLessThanOrEqual(0.2 + 1e-9);
    const bank = r.picks.filter((p) => p.sector === 'Банк').reduce((s, p) => s + p.weight, 0);
    expect(bank).toBeLessThanOrEqual(0.4 + 1e-9);
    expect(r.picks[0]!.reasons).toContain('value');
  });

  it('keeps stocks whose liquidity is not known yet and warns', () => {
    const fresh = pool.map((x) => ({ ...x, avgValue30: null, tradedDaysPct90: null }));
    const r = buildPortfolio(fresh, req);
    expect(r.picks.map((p) => p.ticker)).toContain('ILL');
    expect(r.warnings.some((w) => /түүх хараахан бүрдээгүй/.test(w))).toBe(true);
  });

  it('excludes sectors and warns when too few stocks', () => {
    const r = buildPortfolio(pool, { ...req, excludeSectors: ['Банк'] });
    expect(r.picks).toEqual([]);
    expect(r.warnings[0]).toMatch(/хамгийн багадаа 5/);
  });

  it('warns when the sector cap cannot be satisfied', () => {
    const two = [
      C('A', 'X', 50),
      C('B', 'X', 50),
      C('C', 'Y', 50),
      C('D', 'Y', 50),
      C('E', 'Y', 50),
      C('F', 'X', 50),
    ];
    const r = buildPortfolio(two, { ...req, constraints: { ...constraints, maxStocks: 6 } });
    expect(r.warnings.some((w) => w.includes('салбар'))).toBe(true);
  });
});

describe('allocateShares', () => {
  it('buys whole shares and returns leftover cash', () => {
    const { allocations, cash } = allocateShares(
      [
        { ticker: 'A', weight: 0.5 },
        { ticker: 'B', weight: 0.5 },
      ],
      { A: 300, B: 700 },
      10_000,
    );
    const a = allocations.find((x) => x.ticker === 'A')!;
    const b = allocations.find((x) => x.ticker === 'B')!;
    expect(a.shares * 300 + b.shares * 700 + cash).toBeCloseTo(10_000);
    expect(cash).toBeGreaterThanOrEqual(0);
    expect(cash).toBeLessThan(700);
    expect(a.actualWeight).toBeCloseTo(0.5, 1);
  });

  it('handles amounts smaller than any price', () => {
    const { allocations, cash } = allocateShares([{ ticker: 'A', weight: 1 }], { A: 5000 }, 1000);
    expect(allocations[0]!.shares).toBe(0);
    expect(cash).toBe(1000);
  });
});
