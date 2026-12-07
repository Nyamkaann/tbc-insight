import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  dropIndexSpikes,
  extractIndex,
  extractMovers,
  extractTradeDate,
  isTradingReportUrl,
  latestContiguous,
  parseTradingReport,
  parseTradingReportUrls,
  reconcileIndexSign,
} from './trading-report';

const read = (n: string) => readFileSync(`tests/fixtures/mse/${n}`, 'utf8');
const TOP20 = /[TТ][OО][PП][\s-]*20\b/i;

describe('trading report URLs', () => {
  it('matches daily trading news, not government bond notices', () => {
    expect(
      isTradingReportUrl('https://mse.mn/news/12-dugaar-saryn-4-ny-odriin-ariljaany-medee'),
    ).toBe(true);
    expect(isTradingReportUrl('https://mse.mn/news/ariljaany-medee-1142')).toBe(true);
    expect(isTradingReportUrl('https://mse.mn/news/april-27-2026-trading-report')).toBe(true);
    expect(
      isTradingReportUrl(
        'https://mse.mn/news/zguts-ny-ankhdagch-zakh-zeeliin-ariljaany-medeelel-4351',
      ),
    ).toBe(false);
    expect(isTradingReportUrl('https://mse.mn/trade-report')).toBe(false);
  });

  it('reads loc and lastmod from the sitemap', () => {
    const xml = `<urlset>
      <url><loc>https://mse.mn/news/12-dugaar-saryn-4-ny-odriin-ariljaany-medee</loc><lastmod>2026-12-04T07:26:14.335Z</lastmod></url>
      <url><loc>https://mse.mn/news/suu-khk-nogdol-ashig</loc><lastmod>2026-08-19T00:00:00Z</lastmod></url>
      <url><loc>https://mse.mn/news/ariljaany-medee-954</loc></url>
    </urlset>`;
    expect(parseTradingReportUrls(xml)).toEqual([
      {
        url: 'https://mse.mn/news/12-dugaar-saryn-4-ny-odriin-ariljaany-medee',
        lastmod: '2026-12-04T07:26:14.335Z',
      },
      { url: 'https://mse.mn/news/ariljaany-medee-954', lastmod: null },
    ]);
  });
});

describe('trading report pieces', () => {
  it('reads index level and change in every phrasing', () => {
    expect(extractIndex('ТOП-20 индекс 0.55%-иар өсч, 68,412.01 нэгж болсон бол', TOP20)).toEqual({
      value: 68412.01,
      changePct: 0.0055,
    });
    expect(extractIndex('"TOP 20" индекс 20058.64 нэгж болж 1.86 хувиар өссөн бол', TOP20)).toEqual(
      {
        value: 20058.64,
        changePct: 0.0186,
      },
    );
    expect(extractIndex('ТOП-20 индекс -1.55% хувиар буурч, 42,972.7 нэгж болсон', TOP20)).toEqual({
      value: 42972.7,
      changePct: -0.0155,
    });
    expect(extractIndex('MSE Top 20 index: -0.87%, 50,870.86 points.', TOP20)).toEqual({
      value: 50870.86,
      changePct: -0.0087,
    });
    // тэмдэг ба үг зөрчилдвөл тэмдгийг авна
    expect(
      extractIndex('ТOП-20 индекс -0.28%-иар өсч, 55,064.35 нэгж болсон', TOP20)?.changePct,
    ).toBe(-0.0028);
    expect(extractIndex('Зах зээлийн үнэлгээ өссөн.', TOP20)).toBeNull();
  });

  it('splits movers by sign and tolerates stray quotes', () => {
    expect(extractMovers('"Махимпекс ХК (MMX" +10.25%), (HBO+13.62%), (QPAY -13.03%)')).toEqual({
      gainers: [
        { ticker: 'MMX', changePct: 0.1025 },
        { ticker: 'HBO', changePct: 0.1362 },
      ],
      losers: [{ ticker: 'QPAY', changePct: -0.1303 }],
    });
  });

  it('takes the trading day from the title, then the body, then the publish date', () => {
    // их биед өмнөх мэдээнээс хуулсан огноо үлдсэн: гарчиг зөв
    expect(
      extractTradeDate(
        '3-Р САРЫН 11-НИЙ ӨДРИЙН АРИЛЖААНЫ МЭДЭЭ',
        '2026 оны 3 дугаар сарын 10-ны өдөр энгийн арилжаагаар',
        '2026-03-11',
      ),
    ).toBe('2026-03-11');
    expect(
      extractTradeDate('АРИЛЖААНЫ МЭДЭЭ', '2016 оны 6 дугаар сарын 17-ны өдрийн', '2016-06-18'),
    ).toBe('2016-06-17');
    expect(
      extractTradeDate('12-Р САРЫН 31-НИЙ ӨДРИЙН АРИЛЖААНЫ МЭДЭЭ', 'Энэ өдөр', '2027-01-02'),
    ).toBe('2026-12-31');
    expect(extractTradeDate('АРИЛЖААНЫ МЭДЭЭ', 'Энэ өдөр', '2014-10-22')).toBe('2014-10-22');
  });
});

describe('trading reports (real fixtures)', () => {
  it('parses a 2026 report fully', () => {
    const r = parseTradingReport(read('news-trading-2026-12-04.html'));
    expect(r).toEqual({
      ok: true,
      value: {
        date: '2026-12-04',
        publishedAt: '2026-12-04',
        totalTurnover: 13_013_356_335,
        equity: {
          companies: 52,
          turnover: 683_921_095,
          volume: 646_884,
          advancers: 22,
          decliners: 17,
          unchanged: 13,
        },
        top20: { value: 68412.01, changePct: 0.0055 },
        mseAll: null,
        marketCap: 17_025_462_350_649,
        gainers: [
          { ticker: 'BUK', changePct: 0.108 },
          { ticker: 'MMX', changePct: 0.1025 },
          { ticker: 'MGLA', changePct: 0.0627 },
        ],
        losers: [
          { ticker: 'GAZR', changePct: -0.0226 },
          { ticker: 'AARD', changePct: -0.0167 },
          { ticker: 'TDB', changePct: -0.0129 },
        ],
      },
    });
  });

  it('trusts the title date over a stale date copied into the body', () => {
    const r = parseTradingReport(read('news-trading-2026-03-11-stale-body-date.html'));
    expect(r.ok && r.value).toMatchObject({
      date: '2026-03-11',
      publishedAt: '2026-03-11',
      top20: { value: 53360.71, changePct: 0.0079 },
    });
  });

  it('handles a doubled minus sign (2024)', () => {
    const r = parseTradingReport(read('news-trading-2024-04-09.html'));
    expect(r.ok && r.value).toMatchObject({
      top20: { value: 42972.7, changePct: -0.0155 },
      equity: { advancers: 15, decliners: 30, unchanged: 8 },
      marketCap: 11_064_613_027_547,
    });
  });

  it('parses the 2018 "TOP 20 ... хувиар" phrasing', () => {
    const r = parseTradingReport(read('news-trading-2018-06-29.html'));
    expect(r.ok && r.value).toMatchObject({
      totalTurnover: 389_800_000,
      top20: { value: 20058.64, changePct: 0.0186 },
      equity: { companies: 28, volume: 763_859 },
    });
  });

  it('parses the 2014 format', () => {
    const r = parseTradingReport(read('news-trading-2014-10-22.html'));
    expect(r.ok && r.value).toMatchObject({
      date: '2014-10-22',
      top20: { value: 15627.4, changePct: -0.0015 },
      equity: { companies: 9, turnover: 20_377_404, volume: 18_289 },
    });
  });

  it('keeps MSE ALL separate from TOP-20 (2015)', () => {
    const r = parseTradingReport(read('news-trading-2015-06-25-mse-all.html'));
    expect(r.ok && r.value).toMatchObject({
      top20: null,
      mseAll: { value: 1046.65, changePct: -0.0089 },
    });
  });

  it('rejects a government bond primary-market notice', () => {
    expect(parseTradingReport(read('news-govbond-primary-not-trading.html')).ok).toBe(false);
  });
});

describe('dropIndexSpikes', () => {
  it('drops an isolated spike but keeps a sustained move and the endpoints', () => {
    const s = [100, 101, 1010, 102, 103, 140, 141, 142].map((value, i) => ({
      d: String(i),
      value,
    }));
    expect(dropIndexSpikes(s).map((p) => p.value)).toEqual([100, 101, 102, 103, 140, 141, 142]);
  });
});

describe('reconcileIndexSign', () => {
  const day = (value: number, changePct: number | null) => ({ top20: { value, changePct } });
  it('flips a sign the text got wrong when the size matches the level change', () => {
    // "0.5%-иар буурч" гэсэн ч 51,209.86 → 51,467.79 (+0.50%)
    const out = reconcileIndexSign([day(51209.86, 0.001), day(51467.79, -0.005)]);
    expect(out[1]!.top20.changePct).toBe(0.005);
  });
  it('leaves multi-day gaps and consistent days alone', () => {
    const days = [day(100, null), day(103, -0.01), day(104, 0.0097)];
    expect(reconcileIndexSign(days)).toEqual(days);
  });
});

describe('latestContiguous', () => {
  it('keeps only the run after the last long gap', () => {
    const s = ['2015-01-05', '2015-02-06', '2018-02-19', '2018-02-20', '2018-05-01'].map((d) => ({
      d,
      value: 1,
    }));
    expect(latestContiguous(s).map((p) => p.d)).toEqual(['2018-02-19', '2018-02-20', '2018-05-01']);
  });
});
