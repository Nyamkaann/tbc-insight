/**
 * Долоо хоногийн тойм мэдээг data/-д байгаа бодит өгөгдлөөс бичнэ: `pnpm build:reviews`.
 * Сүлжээнд хандахгүй. Сүүлийн WEEKS долоо хоногийг дахин үүсгэж, өөрчлөгдсөн файлыг л бичнэ.
 */
import { mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  depositRateFile,
  financialsFile,
  fxFile,
  indexFile,
  inflationFile,
  marketDaysFile,
  metricsFile,
  policyRateFile,
  priceHistoryFile,
  reviewFile,
  securitiesFile,
  type PriceBar,
} from '../../src/lib/data/schemas';
import { readJson, writeJsonIfChanged } from '../lib/json-store';
import { log } from '../lib/logger';
import { DATA_PATHS } from '../lib/paths';
import { main } from '../lib/run-job';
import { buildWeeklyReview, mondayOf } from '../reviews/weekly';

const WEEKS = 8;

async function build() {
  const days = (await readJson(DATA_PATHS.marketDays, marketDaysFile))?.days ?? [];
  if (!days.length) return { changed: false, records: 0 };
  const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : 1));

  const bars = new Map<string, PriceBar[]>();
  for (const f of await readdir(DATA_PATHS.pricesDir).catch(() => [] as string[])) {
    if (!f.endsWith('.json')) continue;
    const h = await readJson(join(DATA_PATHS.pricesDir, f), priceHistoryFile);
    if (h && h.sample !== true && h.bars.length) bars.set(h.ticker, h.bars);
  }
  const sampleFinancials = new Set<string>();
  for (const f of await readdir(DATA_PATHS.financialsDir).catch(() => [] as string[])) {
    if (!f.endsWith('.json')) continue;
    const fin = await readJson(join(DATA_PATHS.financialsDir, f), financialsFile);
    if (fin?.sample) sampleFinancials.add(fin.ticker);
  }
  const securities = (await readJson(DATA_PATHS.securities, securitiesFile))?.securities ?? [];
  const metrics = await readJson(DATA_PATHS.metrics, metricsFile);

  const input = {
    days: sorted,
    top20: (await readJson(DATA_PATHS.top20, indexFile))?.series ?? [],
    bars,
    names: Object.fromEntries(securities.map((s) => [s.ticker, s.name])),
    metrics: new Map(metrics && !metrics.sample ? metrics.rows.map((r) => [r.ticker, r]) : []),
    sampleFinancials,
    policy: (await readJson(DATA_PATHS.policyRate, policyRateFile))?.changes ?? [],
    cpi: (await readJson(DATA_PATHS.inflation, inflationFile))?.monthly ?? [],
    fx: (await readJson(DATA_PATHS.fx, fxFile))?.series ?? [],
    deposit: (await readJson(DATA_PATHS.depositRate, depositRateFile))?.monthly ?? [],
  };

  const mondays = [...new Set(sorted.map((d) => mondayOf(d.date)))].slice(-WEEKS);
  await mkdir(DATA_PATHS.reviewsDir, { recursive: true });
  let changed = false;
  let written = 0;
  for (const monday of mondays) {
    const path = join(DATA_PATHS.reviewsDir, `${monday}.json`);
    const review = buildWeeklyReview({ ...input, monday, generatedAt: new Date().toISOString() });
    if (!review) continue;
    // generatedAt-аас өөр юу ч өөрчлөгдөөгүй бол файлыг хөндөхгүй (хоосон commit гаргахгүй)
    const prev = await readJson(path, reviewFile);
    const w = await writeJsonIfChanged(
      path,
      prev ? { ...review, generatedAt: prev.generatedAt } : review,
      reviewFile,
    );
    // Агуулга өөрчлөгдсөн бол шинэ generatedAt-тай дахин бичнэ
    if (w.changed && prev) await writeJsonIfChanged(path, review, reviewFile);
    if (w.changed) {
      changed = true;
      written++;
    }
  }
  log.info('weekly reviews', { weeks: mondays.length, written });
  return { changed, records: written };
}

await main('reviews', { weekly: build });
