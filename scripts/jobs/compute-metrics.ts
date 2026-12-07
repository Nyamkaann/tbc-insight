/**
 * data/prices + data/financials → data/derived/metrics.json, sector-medians.json
 * Шөнө бүр daily workflow-ийн дараа ажиллана. Жишээ өгөгдөл ашигласан бол `sample: true`.
 */
import { join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { HOLIDAYS } from '../../config/market';
import { LIQUIDITY } from '../../config/scoring';
import { computeMetrics, median } from '../../src/lib/core/metrics';
import {
  financialsFile,
  metricsFile,
  priceHistoryFile,
  sectorMediansFile,
  sectorsFile,
  securitiesFile,
  type StockMetricsRow,
} from '../../src/lib/data/schemas';
import { readJson, writeJsonIfChanged } from '../lib/json-store';
import { DATA_PATHS } from '../lib/paths';
import { main } from '../lib/run-job';

const MEDIAN_KEYS = [
  'pe',
  'pb',
  'roe',
  'roa',
  'netMargin',
  'debtToEquity',
  'dividendYield',
  'payoutRatio',
  'epsGrowth',
  'return12m',
] as const;

await main('compute', {
  metrics: async () => {
    const securities = (await readJson(DATA_PATHS.securities, securitiesFile))?.securities ?? [];
    const sectors = (await readJson(DATA_PATHS.sectors, sectorsFile))?.sectors ?? {};
    const files = (await readdir(DATA_PATHS.pricesDir).catch(() => [])).filter((f) =>
      f.endsWith('.json'),
    );
    const rows: StockMetricsRow[] = [];
    let asOf = '0000-00-00';
    const loaded = [];
    for (const f of files) {
      const ticker = f.replace(/\.json$/, '');
      const prices = await readJson(join(DATA_PATHS.pricesDir, f), priceHistoryFile);
      const fin = await readJson(join(DATA_PATHS.financialsDir, f), financialsFile);
      if (!prices) continue;
      const last = [prices.bars.at(-1)?.d, prices.lastClose?.d].filter(Boolean).sort().at(-1);
      if (last && last > asOf) asOf = last;
      loaded.push({ ticker, prices, fin });
    }
    for (const { ticker, prices, fin } of loaded) {
      const sec = securities.find((s) => s.ticker === ticker && s.kind === 'equity');
      const m = computeMetrics({
        bars: prices.bars,
        periods: fin?.periods ?? [],
        asOf,
        thresholds: LIQUIDITY,
        holidays: HOLIDAYS,
        lastClose: prices.lastClose ?? null,
        historyStart: prices.historyStart ?? null,
      });
      rows.push({
        ticker,
        name: sec?.name ?? ticker,
        sector: sectors[ticker] ?? sec?.sector ?? null,
        sample: prices.sample === true || fin?.sample === true,
        ...m,
      });
    }
    rows.sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0));
    const w1 = await writeJsonIfChanged(
      DATA_PATHS.metrics,
      { asOf, generatedAt: new Date().toISOString(), sample: rows.some((r) => r.sample), rows },
      metricsFile,
    );

    const bySector = new Map<string, StockMetricsRow[]>();
    for (const r of rows)
      if (r.sector) (bySector.get(r.sector) ?? bySector.set(r.sector, []).get(r.sector)!).push(r);
    const medians: Record<string, Record<string, number | null>> = { 'Зах зээл': {} };
    for (const k of MEDIAN_KEYS) medians['Зах зээл']![k] = median(rows.map((r) => r[k]));
    for (const [sector, list] of bySector) {
      medians[sector] = Object.fromEntries(
        MEDIAN_KEYS.map((k) => [k, median(list.map((r) => r[k]))]),
      );
    }
    await writeJsonIfChanged(
      DATA_PATHS.sectorMedians,
      { asOf, sectors: medians },
      sectorMediansFile,
    );
    return { changed: w1.changed, records: rows.length };
  },
});
