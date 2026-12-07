/**
 * Эх сурвалж тус бүрийн task: татах → zod-оор шалгах → өөрчлөгдсөн бол бичих.
 * Шалгалтад унавал алдаа шидэж, хуучин файл хэвээр үлдэнэ (run-job.ts төлвийг бичнэ).
 */
import { SOURCES } from '../../config/sources';
import { normalizeCompanyName } from '../../src/lib/core/normalize';
import {
  depositRateFile,
  disclosuresFile,
  dividendsFile,
  fxFile,
  indexFile,
  inflationFile,
  marketDaysFile,
  policyRateFile,
  priceHistoryFile,
  quotesFile,
  securitiesFile,
  type Disclosure,
  type Dividend,
  type MarketDay,
  type SecuritiesFile,
} from '../../src/lib/data/schemas';
import type { HttpClient } from '../lib/http';
import { readJson, writeJsonIfChanged } from '../lib/json-store';
import { log } from '../lib/logger';
import { mergeByKey } from '../lib/merge';
import { DATA_PATHS, ROOT } from '../lib/paths';
import type { TaskResult } from '../lib/run-job';
import {
  fetchFx,
  fetchInflation,
  fetchPolicyRate,
  MONGOLBANK_PAGES,
} from '../sources/mongolbank/fetch';
import { DEPOSIT_RATE_PAGE, fetchDepositRate } from '../sources/statmongolbank/fetch';
import { DEPOSIT_RATE } from '../sources/statmongolbank/parse';
import {
  DISCLOSURE_CATEGORIES,
  fetchDisclosures,
  fetchSecurities,
  OPEN_MSE_HOME,
} from '../sources/openmse/fetch';
import { buildAliasIndex } from '../sources/openmse/parse';
import {
  fetchDividendNews,
  fetchDividendNewsUrls,
  fetchTradingReport,
  fetchTradingReportUrls,
  MSE_SITEMAP,
} from '../sources/mse/fetch';
import { slugFromUrl } from '../sources/mse/parse';
import {
  dropIndexSpikes,
  latestContiguous,
  reconcileIndexSign,
} from '../sources/mse/trading-report';
import { z } from 'zod';
import manualAliases from '../../config/aliases.json';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { fetchMiCompanies, fetchMiTrades } from '../sources/marketinfo/fetch';
import {
  buildQuotes,
  tradesByTicker,
  updateHistory,
  type MiCompanyFull,
  type MiTradeFull,
} from '../sources/marketinfo/prices';

const nowIso = () => new Date().toISOString();
/** ULAT огноо YYYY-MM-DD */
export function ulatDate(offsetDays = 0, from = new Date()): string {
  return new Date(from.getTime() + 8 * 3600_000 + offsetDays * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

// ---------------- Монголбанк ----------------
export async function taskFx(http: HttpClient): Promise<TaskResult> {
  const existing = await readJson(DATA_PATHS.fx, fxFile);
  const today = ulatDate();
  const incoming = [];
  if (!existing) {
    // Анхны backfill: сүүлийн 5 жил, жилээр хувааж
    const startYear = Number(today.slice(0, 4)) - 5;
    for (let y = startYear; y <= Number(today.slice(0, 4)); y++) {
      incoming.push(
        ...(await fetchFx(http, `${y}-01-01`, `${y}-12-31` < today ? `${y}-12-31` : today)),
      );
    }
  } else {
    incoming.push(...(await fetchFx(http, ulatDate(-14), today)));
  }
  const series = mergeByKey(existing?.series ?? [], incoming, (p) => p.date);
  const w = await writeJsonIfChanged(
    DATA_PATHS.fx,
    {
      source: SOURCES.mongolbank.name,
      sourceUrl: MONGOLBANK_PAGES.fx,
      fetchedAt: nowIso(),
      base: 'MNT' as const,
      series,
    },
    fxFile,
  );
  return { changed: w.changed, records: series.length };
}

export async function taskPolicyRate(http: HttpClient): Promise<TaskResult> {
  const changes = await fetchPolicyRate(http, '2010-01-01', ulatDate());
  const w = await writeJsonIfChanged(
    DATA_PATHS.policyRate,
    {
      source: SOURCES.mongolbank.name,
      sourceUrl: MONGOLBANK_PAGES.policy,
      fetchedAt: nowIso(),
      changes,
    },
    policyRateFile,
  );
  return { changed: w.changed, records: changes.length };
}

export async function taskInflation(http: HttpClient): Promise<TaskResult> {
  const monthly = await fetchInflation(http, '2012-01', ulatDate().slice(0, 7));
  const w = await writeJsonIfChanged(
    DATA_PATHS.inflation,
    {
      source: `${SOURCES.mongolbank.name} (ҮСХ)`,
      sourceUrl: MONGOLBANK_PAGES.inflation,
      fetchedAt: nowIso(),
      monthly,
    },
    inflationFile,
  );
  return { changed: w.changed, records: monthly.length };
}

export async function taskDepositRate(http: HttpClient): Promise<TaskResult> {
  const today = ulatDate();
  const existing = await readJson(DATA_PATHS.depositRate, depositRateFile);
  const startYear = existing ? Number(today.slice(0, 4)) - 1 : 2015;
  const incoming = await fetchDepositRate(
    http,
    { year: startYear, month: 1 },
    { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) },
  );
  const monthly = mergeByKey(existing?.monthly ?? [], incoming, (p) => p.month);
  const w = await writeJsonIfChanged(
    DATA_PATHS.depositRate,
    {
      source: SOURCES.statMongolbank.name,
      sourceUrl: DEPOSIT_RATE_PAGE,
      fetchedAt: nowIso(),
      indicator: DEPOSIT_RATE.name,
      monthly,
    },
    depositRateFile,
  );
  return { changed: w.changed, records: monthly.length };
}

// ---------------- open.mse.mn ----------------
export async function taskSecurities(http: HttpClient): Promise<TaskResult> {
  const parsed = await fetchSecurities(http);
  if (parsed.length < 100)
    throw new Error(`open.mse.mn: only ${parsed.length} securities parsed (expected >100)`);
  const existing = await readJson(DATA_PATHS.securities, securitiesFile);
  const prevByTicker = new Map(existing?.securities.map((s) => [s.ticker, s]));
  const securities = parsed
    .map((p) => {
      const prev = prevByTicker.get(p.ticker);
      // Гараар нэмсэн alias, салбарыг хадгална
      const manual = (manualAliases.aliases as Record<string, string[]>)[p.ticker] ?? [];
      const aliases = [
        ...new Set([
          normalizeCompanyName(p.name),
          ...manual.map(normalizeCompanyName),
          ...(prev?.aliases ?? []),
        ]),
      ];
      return {
        openMseId: p.openMseId,
        ticker: p.ticker,
        name: p.name,
        aliases,
        sector: prev?.sector ?? null,
        kind:
          /^B[DL]-/.test(p.name) || /бонд|bond/i.test(p.name)
            ? ('bond' as const)
            : ('equity' as const),
      };
    })
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
  const w = await writeJsonIfChanged(
    DATA_PATHS.securities,
    { source: SOURCES.openMse.name, sourceUrl: OPEN_MSE_HOME, fetchedAt: nowIso(), securities },
    securitiesFile,
  );
  return { changed: w.changed, records: securities.length };
}

async function loadAliasLookup(): Promise<(name: string) => string | null> {
  const sec: SecuritiesFile | null = await readJson(DATA_PATHS.securities, securitiesFile);
  return buildAliasIndex(sec?.securities ?? []);
}

export async function taskDisclosures(http: HttpClient): Promise<TaskResult> {
  const existing = await readJson(DATA_PATHS.disclosures, disclosuresFile);
  const start = existing ? ulatDate(-45) : `${Number(ulatDate().slice(0, 4)) - 6}-01-01`;
  const end = ulatDate();
  const find = await loadAliasLookup();
  const incoming: Disclosure[] = [];
  for (const categoryId of Object.values(DISCLOSURE_CATEGORIES)) {
    const rows = await fetchDisclosures(http, categoryId, start, end, existing ? 10 : 200);
    incoming.push(...rows.map((r) => ({ ...r, ticker: find(r.company) })));
  }
  const items = mergeByKey(
    existing?.items ?? [],
    incoming,
    (d) => `${d.date}|${d.categoryId}|${d.openMseId}`,
  );
  const w = await writeJsonIfChanged(
    DATA_PATHS.disclosures,
    { source: SOURCES.openMse.name, sourceUrl: OPEN_MSE_HOME, fetchedAt: nowIso(), items },
    disclosuresFile,
  );
  return { changed: w.changed, records: items.length };
}

// ---------------- mse.mn ногдол ашгийн мэдээ ----------------
const newsIndexPath = join(ROOT, 'data', 'meta', 'mse-dividend-news.json');
const newsIndexSchema = z.object({
  processed: z.record(z.string(), z.enum(['ok', 'not-dividend', 'no-dps', 'no-date', 'error'])),
});

export async function taskDividends(
  http: HttpClient,
  { maxNew = Number(process.env.MSE_NEWS_MAX ?? 40) } = {},
): Promise<TaskResult> {
  const index = (await readJson(newsIndexPath, newsIndexSchema)) ?? { processed: {} };
  const existing = await readJson(DATA_PATHS.dividends, dividendsFile);
  const find = await loadAliasLookup();

  const urls = await fetchDividendNewsUrls(http);
  // Sitemap нь хуучнаас шинэ рүү эрэмбэлэгдсэн тул сүүлээс нь (шинэ) эхэлнэ. "error"-ийг дахин оролдоно.
  const pending = urls.filter((u) => {
    const s = index.processed[slugFromUrl(u)];
    return s === undefined || s === 'error';
  });
  const batch = pending.reverse().slice(0, maxNew);
  const incoming: Dividend[] = [];
  for (const url of batch) {
    const slug = slugFromUrl(url);
    try {
      const r = await fetchDividendNews(http, url);
      index.processed[slug] = r.ok ? 'ok' : r.reason;
      if (r.ok) {
        incoming.push({
          id: slug,
          ticker: find(r.value.company),
          company: r.value.company,
          period: r.value.period,
          dps: r.value.dps,
          totalAmount: r.value.totalAmount,
          recordDate: r.value.recordDate,
          payBy: r.value.payBy,
          announcedAt: r.value.announcedAt,
          sourceUrl: url,
          ...(r.value.additional && { additional: true }),
        });
      }
    } catch (err) {
      index.processed[slug] = 'error';
      log.warn(`dividend news failed ${url}`, { error: String(err) });
    }
  }
  const dividends = mergeByKey(existing?.dividends ?? [], incoming, (d) => d.id).sort(
    (a, b) => b.announcedAt.localeCompare(a.announcedAt) || a.id.localeCompare(b.id),
  );
  const w = await writeJsonIfChanged(
    DATA_PATHS.dividends,
    { source: SOURCES.mse.name, sourceUrl: MSE_SITEMAP, fetchedAt: nowIso(), dividends },
    dividendsFile,
  );
  await writeJsonIfChanged(newsIndexPath, index, newsIndexSchema);
  log.info('dividend news', {
    pending: pending.length,
    processed: batch.length,
    parsed: incoming.length,
    remaining: Math.max(0, pending.length - batch.length),
  });
  return { changed: w.changed, records: dividends.length };
}

// ---------------- mse.mn өдрийн арилжааны мэдээ → зах зээлийн хураангуй, TOP-20 ----------------
const tradingIndexPath = join(ROOT, 'data', 'meta', 'mse-trading-news.json');
const tradingIndexSchema = z.object({
  processed: z.record(z.string(), z.enum(['ok', 'not-report', 'no-date', 'no-data', 'error'])),
});

/** Нэг өдрийн хоёр мэдээ (монгол, англи, засварласан) байвал илүү бүрэн мэдээлэлтэйг нь үлдээнэ */
function completeness(d: MarketDay): number {
  const eq = Object.values(d.equity).filter((v) => v !== null).length;
  return (
    eq +
    (d.top20 ? 3 : 0) +
    (d.mseAll ? 1 : 0) +
    (d.marketCap ? 1 : 0) +
    (d.totalTurnover ? 1 : 0) +
    d.gainers.length +
    d.losers.length
  );
}

export async function taskTradingReports(
  http: HttpClient,
  { maxNew = Number(process.env.MSE_TRADING_MAX ?? 40) } = {},
): Promise<TaskResult> {
  const index = (await readJson(tradingIndexPath, tradingIndexSchema)) ?? { processed: {} };
  const existing = await readJson(DATA_PATHS.marketDays, marketDaysFile);

  const entries = await fetchTradingReportUrls(http);
  const pending = entries
    .filter((e) => {
      const st = index.processed[slugFromUrl(e.url)];
      return st === undefined || st === 'error';
    })
    // Шинэ мэдээнээс эхэлнэ (lastmod-гүйг хамгийн сүүлд)
    .sort((a, b) => (b.lastmod ?? '').localeCompare(a.lastmod ?? ''));
  const batch = pending.slice(0, maxNew);

  const byDate = new Map<string, MarketDay>((existing?.days ?? []).map((d) => [d.date, d]));
  let parsed = 0;
  for (const { url } of batch) {
    const slug = slugFromUrl(url);
    try {
      const r = await fetchTradingReport(http, url);
      index.processed[slug] = r.ok ? 'ok' : r.reason;
      if (!r.ok) continue;
      parsed++;
      const day: MarketDay = { ...r.value, sourceUrl: url };
      const prev = byDate.get(day.date);
      if (!prev || completeness(day) > completeness(prev)) byDate.set(day.date, day);
    } catch (err) {
      index.processed[slug] = 'error';
      log.warn(`trading news failed ${url}`, { error: String(err) });
    }
  }

  const days = reconcileIndexSign(
    [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
  );
  const w = await writeJsonIfChanged(
    DATA_PATHS.marketDays,
    { source: SOURCES.mse.name, sourceUrl: MSE_SITEMAP, fetchedAt: nowIso(), days },
    marketDaysFile,
  );
  await writeJsonIfChanged(tradingIndexPath, index, tradingIndexSchema);

  // TOP-20-ын бодит цуваа (жишээ өгөгдлийг орлоно)
  const raw = days.flatMap((d) => (d.top20 ? [{ d: d.date, value: d.top20.value }] : []));
  const series = latestContiguous(dropIndexSpikes(raw));
  if (series.length > 0) {
    const last = days.findLast((d) => d.top20);
    await writeJsonIfChanged(
      DATA_PATHS.top20,
      {
        source: SOURCES.mse.name,
        sourceUrl: last?.sourceUrl ?? MSE_SITEMAP,
        fetchedAt: nowIso(),
        name: 'MSE TOP-20',
        series,
      },
      indexFile,
    );
  }

  log.info('trading news', {
    pending: pending.length,
    processed: batch.length,
    parsed,
    days: days.length,
    top20Points: series.length,
    droppedSpikes: raw.length - series.length,
    remaining: Math.max(0, pending.length - batch.length),
  });
  return { changed: w.changed, records: days.length };
}

// ---------------- Хувьцааны ханш (marketinfo.mn) ----------------
/**
 * Хувьцаа бүрийн бодит ханш: quotes.json + өдрийн бар (data/prices/daily). Жишээ ханшийг орлоно.
 * Нэвтрэлтгүй хоёр endpoint-оос л уншина (docs/data-sources.md §1a).
 */
export async function taskMarketinfoPrices(http: HttpClient): Promise<TaskResult> {
  const fetchedAt = nowIso();
  const [trades, companies] = [
    (await fetchMiTrades(http)) as MiTradeFull[],
    (await fetchMiCompanies(http)) as MiCompanyFull[],
  ];
  const securities = (await readJson(DATA_PATHS.securities, securitiesFile))?.securities ?? [];
  const tickers = new Set(securities.filter((s) => s.kind === 'equity').map((s) => s.ticker));
  if (!tickers.size) throw new Error('securities.json хоосон: ханш бичих хувьцааны жагсаалт алга');

  const quotes = buildQuotes(trades, companies, tickers, fetchedAt);
  if (quotes.quotes.length < 10)
    throw new Error(`marketinfo: ердөө ${quotes.quotes.length} хувьцааны ханш ирлээ`);
  let changed = (await writeJsonIfChanged(DATA_PATHS.quotes, quotes, quotesFile)).changed;

  const traded = tradesByTicker(trades);
  const bySymbol = new Map(companies.map((c) => [c.symbol.trim(), c]));
  await mkdir(DATA_PATHS.pricesDir, { recursive: true });
  let written = 0;
  for (const ticker of tickers) {
    const path = join(DATA_PATHS.pricesDir, `${ticker}.json`);
    const existing = await readJson(path, priceHistoryFile);
    const next = updateHistory(
      existing,
      ticker,
      traded.get(ticker),
      bySymbol.get(ticker),
      fetchedAt,
    );
    if (!next) continue;
    const w = await writeJsonIfChanged(path, next, priceHistoryFile);
    changed ||= w.changed;
    written++;
  }
  log.info('marketinfo prices', { quotes: quotes.quotes.length, traded: traded.size, written });
  return { changed, records: quotes.quotes.length };
}
