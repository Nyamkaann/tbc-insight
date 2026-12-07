import { describe, expect, it } from 'vitest';
import {
  reviewFile,
  type MarketDay,
  type PriceBar,
  type StockMetricsRow,
} from '../../src/lib/data/schemas';
import { amount, buildWeeklyReview, mondayOf, stockWeeks, type WeeklyInput } from './weekly';

const day = (date: string, over: Partial<MarketDay> = {}): MarketDay => ({
  date,
  publishedAt: date,
  sourceUrl: `https://mse.mn/news/${date}`,
  totalTurnover: 10e9,
  equity: {
    companies: 30,
    turnover: 1e9,
    volume: 1000,
    advancers: 10,
    decliners: 10,
    unchanged: 10,
  },
  top20: null,
  mseAll: null,
  marketCap: 17e12,
  gainers: [],
  losers: [],
  ...over,
});
const bar = (d: string, c: number, val: number, pc?: number): PriceBar => ({
  d,
  o: c,
  h: c,
  l: c,
  c,
  v: Math.round(val / c),
  val,
  ...(pc && { pc }),
});

function input(over: Partial<WeeklyInput> = {}): WeeklyInput {
  return {
    monday: '2026-11-30',
    days: [
      day('2026-11-27', { marketCap: 16e12 }),
      day('2026-11-30'),
      day('2026-12-01'),
      day('2026-12-04', { equity: { ...day('x').equity, turnover: 2e9 } }),
    ],
    top20: [
      { d: '2026-11-27', value: 100 },
      { d: '2026-12-04', value: 102 },
    ],
    bars: new Map(),
    names: { APU: 'АПУ ХК', KHAN: 'Хаан банк ХК', TDB: 'Худалдаа хөгжлийн банк ХК' },
    metrics: new Map(),
    sampleFinancials: new Set(),
    policy: [
      {
        effectiveFrom: '2026-06-01',
        policyRate: 0.13,
        repo: null,
        overnightDeposit: null,
        overnightRepo: null,
      },
      {
        effectiveFrom: '2026-11-03',
        policyRate: 0.125,
        repo: null,
        overnightDeposit: null,
        overnightRepo: null,
      },
    ],
    cpi: [
      { month: '2026-09', yoy: 0.129, mom: null, ytd: null, coreYoy: null, ulaanbaatarYoy: null },
      { month: '2026-10', yoy: 0.134, mom: null, ytd: null, coreYoy: 0.074, ulaanbaatarYoy: 0.121 },
    ],
    fx: [
      { date: '2026-11-27', rates: { USD: 3600 } },
      { date: '2026-12-04', rates: { USD: 3618 } },
    ],
    deposit: [{ month: '2026-10', rate: 0.12 }],
    generatedAt: '2026-12-07T10:00:00.000Z',
    ...over,
  };
}

describe('helpers', () => {
  it('mondayOf', () => {
    expect(mondayOf('2026-12-04')).toBe('2026-11-30');
    expect(mondayOf('2026-11-30')).toBe('2026-11-30');
    expect(mondayOf('2026-12-06')).toBe('2026-11-30');
  });
  it('amount', () => {
    expect(amount(4e9)).toBe('4.00 тэрбум');
    expect(amount(17.03e12)).toBe('17.03 их наяд');
    expect(amount(12_340_000)).toBe('12.3 сая');
  });
  it('stockWeeks: өмнөх долоо хоногийн хаалт, байхгүй бол эхний барын pc', () => {
    const weeks = stockWeeks(
      new Map([
        ['APU', [bar('2026-11-27', 1000, 1e6), bar('2026-12-02', 1100, 5e6)]],
        ['KHAN', [bar('2026-12-03', 1900, 2e6, 2000)]],
        ['TDB', [bar('2026-11-20', 10000, 1e6)]],
      ]),
      '2026-11-30',
      '2026-12-06',
    );
    expect(weeks.map((w) => w.ticker)).toEqual(['APU', 'KHAN']);
    expect(weeks[0]!.change).toBeCloseTo(0.1);
    expect(weeks[1]!.change).toBeCloseTo(-0.05);
    expect(weeks[0]!.value).toBe(5e6);
  });
});

describe('buildWeeklyReview', () => {
  it('арилжаагүй долоо хоногт null', () => {
    expect(buildWeeklyReview(input({ monday: '2026-12-07' }))).toBeNull();
  });

  it('индекс, арилжаа, макро: schema-д таарна, тоо бүр эх өгөгдлөөс', () => {
    const r = buildWeeklyReview(input())!;
    expect(() => reviewFile.parse(r)).not.toThrow();
    expect(r).toMatchObject({
      id: '2026-11-30',
      from: '2026-11-30',
      to: '2026-12-04',
      tradingDays: 3,
    });
    const market = r.sections.find((s) => s.id === 'market')!;
    expect(market.title).toBe('TOP-20 индекс долоо хоногт 2.00%-иар өслөө');
    const text = market.paragraphs.join(' ');
    expect(text).toContain('17.00 их наяд төгрөг болов (+6.25%)');
    // 1+1+2 тэрбум, өмнөх долоо хоногт 1 тэрбум
    expect(text).toContain(
      'нийт 4.00 тэрбум төгрөгийн арилжаа хийгдсэн нь өмнөх долоо хоногоос 300.00%-иар өссөн',
    );
    expect(market.table).toBeUndefined();

    const macro = r.sections.find((s) => s.id === 'macro')!.paragraphs.join(' ');
    expect(macro).toContain(
      'бодлогын хүү 12.5% байна (сүүлийн шийдвэр 2026.11.03, 0.5 нэгж хувиар бууруулсан)',
    );
    expect(macro).toContain(
      '10-р сард жилийн инфляц 13.4% болж, өмнөх сарын 12.9%-иас өссөн; суурь инфляц 7.4%',
    );
    expect(macro).toContain('төгрөг 0.50%-иар суларсан');
    expect(r.lead).toBe(
      'TOP-20 индекс долоо хоногт 2.00%-иар өслөө. Инфляц 13.4%, бодлогын хүү 12.5%.',
    );
  });

  it('хувьцааны бар байвал тэргүүлэгч, өсөлт/бууралт, хүснэгт, онцлох хувьцаа', () => {
    const metrics = new Map([
      [
        'KHAN',
        {
          ticker: 'KHAN',
          pe: 6.2,
          pb: 1.4,
          roe: 0.25,
          marketCap: 2e12,
          dividendYield: 0.05,
          basis: { ttm: '2026-Q3', balance: '2026-Q3' },
        } as unknown as StockMetricsRow,
      ],
    ]);
    const r = buildWeeklyReview(
      input({
        metrics,
        bars: new Map([
          ['APU', [bar('2026-11-27', 1000, 1e6), bar('2026-12-02', 950, 60e6)]],
          ['KHAN', [bar('2026-11-27', 2000, 1e6), bar('2026-12-04', 2100, 30e6)]],
          ['TDB', [bar('2026-12-01', 11000, 10e6, 10000)]],
        ]),
      }),
    )!;
    const market = r.sections.find((s) => s.id === 'market')!;
    // APU 60 сая / 100 сая = 60%
    expect(market.title).toBe(
      'АПУ ХК (APU) долоо хоногийн хувьцааны арилжааны 60%-ийг дангаараа бүрдүүлэв',
    );
    expect(market.table!.rows.map((row) => row[0])).toEqual(['APU', 'KHAN', 'TDB']);
    expect(market.table!.rows[0]).toEqual(['APU', '950.00', '−5.00%', '60.0 сая']);
    expect(market.paragraphs.join(' ')).toContain(
      'Нийт 3 хувьцаа арилжаалагдсанаас 2 нь өсөж, 1 нь буурсан',
    );

    // TDB хамгийн их өссөн боловч санхүүгийн үзүүлэлтгүй → KHAN
    const featured = r.sections.find((s) => s.id === 'featured')!;
    expect(featured.title).toBe('Хаан банк ХК (KHAN)');
    expect(featured.paragraphs[1]).toContain('P/E 6.2x, P/B 1.4x, ROE 25.0%');
    expect(r.tickers).toEqual(expect.arrayContaining(['APU', 'KHAN', 'TDB']));
    expect(r.sources.map((s) => s.name)).toContain('marketinfo.mn (хувьцааны ханш)');
  });

  it('жишээ санхүүтэй хувьцааг онцлохгүй', () => {
    const r = buildWeeklyReview(
      input({
        sampleFinancials: new Set(['KHAN']),
        metrics: new Map([
          ['KHAN', { ticker: 'KHAN', pe: 6, pb: 1, basis: {} } as unknown as StockMetricsRow],
        ]),
        bars: new Map([['KHAN', [bar('2026-11-27', 2000, 1e6), bar('2026-12-04', 2100, 30e6)]]]),
      }),
    )!;
    expect(r.sections.some((s) => s.id === 'featured')).toBe(false);
  });
});
