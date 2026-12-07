/**
 * Build үед data/*.json-ийг zod-оор шалгаж уншина (static site, сервер байхгүй).
 * Файл байхгүй бол null буцааж, хуудас нь EmptyState харуулна.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ZodType } from 'zod';
import {
  depositRateFile,
  disclosuresFile,
  dividendsFile,
  financialsFile,
  fxFile,
  indexFile,
  inflationFile,
  marketDaysFile,
  metricsFile,
  policyRateFile,
  priceHistoryFile,
  quotesFile,
  reviewFile,
  type ReviewFile,
  sectorMediansFile,
  securitiesFile,
  statusFile,
  scoresFile,
  backtestFile,
} from './schemas';

const ROOT = process.cwd();
const cache = new Map<string, unknown>();

function load<T>(rel: string, schema: ZodType<T>): T | null {
  if (cache.has(rel)) return cache.get(rel) as T | null;
  const path = join(ROOT, rel);
  const value = existsSync(path) ? schema.parse(JSON.parse(readFileSync(path, 'utf8'))) : null;
  cache.set(rel, value);
  return value;
}

export const loadSecurities = () => load('data/securities.json', securitiesFile);
export const loadMetrics = () => load('data/derived/metrics.json', metricsFile);
export const loadSectorMedians = () => load('data/derived/sector-medians.json', sectorMediansFile);
export const loadDividends = () => load('data/dividends.json', dividendsFile);
export const loadDisclosures = () => load('data/disclosures.json', disclosuresFile);
export const loadFx = () => load('data/macro/fx.json', fxFile);
export const loadPolicyRate = () => load('data/macro/policy-rate.json', policyRateFile);
export const loadInflation = () => load('data/macro/cpi.json', inflationFile);
export const loadDepositRate = () => load('data/macro/deposit-rate.json', depositRateFile);
export const loadTop20 = () => load('data/market/top20.json', indexFile);
export const loadMarketDays = () => load('data/market/daily.json', marketDaysFile);
export const loadQuotes = () => load('public/data/live/quotes.json', quotesFile);
export const loadScores = () => load('data/derived/scores.json', scoresFile);
export const loadBacktest = () => load('data/derived/backtest.json', backtestFile);
export const loadStatus = () => load('data/meta/status.json', statusFile);
export const loadPrices = (ticker: string) => load(`data/prices/daily/${ticker}.json`, priceHistoryFile);
export const loadFinancials = (ticker: string) => load(`data/financials/${ticker}.json`, financialsFile);

/** Долоо хоногийн тойм мэдээ, шинэ нь эхэндээ */
export function loadWeeklyReviews(): ReviewFile[] {
  const dir = join(ROOT, 'data/reviews/weekly');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => load(`data/reviews/weekly/${f}`, reviewFile))
    .filter((r): r is ReviewFile => r !== null)
    .sort((a, b) => (a.id < b.id ? 1 : -1));
}

export function tickersWithPrices(): string[] {
  const dir = join(ROOT, 'data/prices/daily');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')) : [];
}

/** Долоо хоногийн сүүлийн хаалт (харьцуулалтын chart-ийн хэмжээг багасгах) */
export function weeklyCloses(ticker: string): Array<{ d: string; value: number }> {
  const bars = loadPrices(ticker)?.bars ?? [];
  const out = new Map<string, { d: string; value: number }>();
  for (const b of bars) {
    const t = new Date(`${b.d}T00:00:00Z`);
    const monday = new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
    out.set(monday, { d: b.d, value: b.c });
  }
  return [...out.values()];
}
