/**
 * Factor оноо (data/derived/scores.json) болон сар бүрийн backtest (data/derived/backtest.json).
 * Шөнө бүр compute-metrics-ийн дараа ажиллана. Look-ahead bias: сонголт бүрт asOf-оос өмнөх өгөгдөл.
 */
import { join } from 'node:path';
import { readdir, rm } from 'node:fs/promises';
import { HOLIDAYS } from '../../config/market';
import { BACKTEST, LIQUIDITY, PORTFOLIO_CONSTRAINTS, RISK_PROFILES } from '../../config/scoring';
import {
  firstTradingDayOfMonths,
  performanceStats,
  runBacktest,
} from '../../src/lib/core/backtest';
import { closeOnOrBefore } from '../../src/lib/core/metrics';
import { buildPortfolio, type Candidate } from '../../src/lib/core/portfolio';
import { computeScores } from '../../src/lib/core/scoring';
import {
  backtestFile,
  depositRateFile,
  dividendsFile,
  financialsFile,
  indexFile,
  priceHistoryFile,
  scoresFile,
  sectorsFile,
  securitiesFile,
} from '../../src/lib/data/schemas';
import { scoringInputFor, type StockData } from '../../src/lib/scoring-inputs';
import { readJson, writeJsonIfChanged } from '../lib/json-store';
import { DATA_PATHS } from '../lib/paths';
import { main } from '../lib/run-job';

async function loadUniverse(): Promise<{
  stocks: StockData[];
  names: Record<string, string>;
  sample: boolean;
  asOf: string;
}> {
  const securities = (await readJson(DATA_PATHS.securities, securitiesFile))?.securities ?? [];
  const sectors = (await readJson(DATA_PATHS.sectors, sectorsFile))?.sectors ?? {};
  const dividends = (await readJson(DATA_PATHS.dividends, dividendsFile))?.dividends ?? [];
  const files = (await readdir(DATA_PATHS.pricesDir).catch(() => [])).filter((f) =>
    f.endsWith('.json'),
  );
  const stocks: StockData[] = [];
  let sample = false;
  let asOf = '0000-00-00';
  for (const f of files) {
    const ticker = f.replace(/\.json$/, '');
    const prices = await readJson(join(DATA_PATHS.pricesDir, f), priceHistoryFile);
    if (!prices || (prices.bars.length === 0 && !prices.lastClose)) continue;
    const financials = await readJson(join(DATA_PATHS.financialsDir, f), financialsFile);
    // Жишээ санхүүгийн тайлантай хувьцааг (Голомт гэх мэт) оноо, багцад оруулахгүй: худал тоогоор сонгогдоно
    if (financials?.sample === true) continue;
    sample ||= prices.sample === true;
    const last = [prices.bars.at(-1)?.d, prices.lastClose?.d].filter(Boolean).sort().at(-1);
    if (last && last > asOf) asOf = last;
    stocks.push({
      ticker,
      sector: sectors[ticker] ?? null,
      prices,
      financials,
      dividends: dividends.filter((d) => d.ticker === ticker),
    });
  }
  const names = Object.fromEntries(
    securities.filter((s) => s.kind === 'equity').map((s) => [s.ticker, s.name]),
  );
  return { stocks, names, sample, asOf };
}

function scoreAt(stocks: StockData[], asOf: string) {
  const inputs = stocks
    .map((s) => scoringInputFor(s, asOf, LIQUIDITY, HOLIDAYS))
    .filter((x): x is NonNullable<typeof x> => x !== null);
  const scores = computeScores(inputs);
  return inputs.map((inp, i) => ({ inp, score: scores[i]! }));
}

await main('compute', {
  scores: async () => {
    const { stocks, names, sample, asOf } = await loadUniverse();
    const rows = scoreAt(stocks, asOf).map(({ inp, score }) => ({
      ticker: inp.ticker,
      name: names[inp.ticker] ?? inp.ticker,
      sector: inp.sector,
      price: inp.price,
      avgValue30: inp.avgValue30,
      tradedDaysPct90: inp.tradedDaysPct90,
      factors: score.factors,
      missing: score.missing,
      components: score.components as Record<string, number>,
    }));
    const w = await writeJsonIfChanged(
      DATA_PATHS.scores,
      { asOf, generatedAt: new Date().toISOString(), sample, rows },
      scoresFile,
    );
    return { changed: w.changed, records: rows.length };
  },

  backtest: async () => {
    const { stocks, names, sample, asOf } = await loadUniverse();
    const profile = RISK_PROFILES[BACKTEST.profile];
    const allDays = [...new Set(stocks.flatMap((s) => s.prices.bars.map((b) => b.d)))].sort();
    const start = new Date(`${allDays[0] ?? '1970-01-01'}T00:00:00Z`);
    start.setUTCMonth(start.getUTCMonth() + BACKTEST.warmupMonths);
    const dates = firstTradingDayOfMonths(
      allDays.filter((d) => d >= start.toISOString().slice(0, 10)),
    );
    if (dates.at(-1) !== allDays.at(-1)) dates.push(allDays.at(-1)!);
    if (allDays.length === 0 || dates.length < 3) {
      // Бодит ханшийн түүх хуримтлагдаж байна (marketinfo-оос өдөр бүр). Хуучин (жишээ) backtest-ийг
      // бодит мэт харуулахгүйн тулд устгана. Хуудас нь "түүх хуримтлагдаж байна" гэж харуулна.
      await rm(DATA_PATHS.backtest, { force: true });
      return { changed: true, records: 0 };
    }

    const byTicker = new Map(stocks.map((s) => [s.ticker, s]));
    const priceAt = (t: string, d: string) =>
      closeOnOrBefore(byTicker.get(t)?.prices.bars ?? [], d)?.c ?? null;
    const dayBefore = (d: string) =>
      new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

    const periods = runBacktest({
      dates,
      costPerTrade: BACKTEST.costPerTrade,
      priceAt,
      select: (d0) => {
        const asOfSel = dayBefore(d0); // шийдвэрийг өмнөх өдрийн хаалтаар
        const candidates: Candidate[] = scoreAt(stocks, asOfSel).map(({ inp, score }) => ({
          ticker: inp.ticker,
          name: names[inp.ticker] ?? inp.ticker,
          sector: inp.sector,
          price: inp.price,
          avgValue30: inp.avgValue30,
          tradedDaysPct90: inp.tradedDaysPct90,
          factors: score.factors,
        }));
        const r = buildPortfolio(candidates, {
          weights: profile.weights,
          liquidity: profile.liquidity,
          constraints: PORTFOLIO_CONSTRAINTS,
        });
        return new Map(r.picks.map((p) => [p.ticker, p.weight]));
      },
    });

    // Харьцуулалт: TOP-20, хадгаламж (сар бүрийн хүү / 12)
    const top20 = await readJson(DATA_PATHS.top20, indexFile);
    const idxAt = (d: string) => {
      const s = top20?.series ?? [];
      let v: number | null = null;
      for (const p of s) if (p.d <= d) v = p.value;
      return v;
    };
    const dep = (await readJson(DATA_PATHS.depositRate, depositRateFile))?.monthly ?? [];
    const depAt = (d: string) =>
      [...dep].reverse().find((p) => p.month <= d.slice(0, 7))?.rate ?? dep[0]?.rate ?? 0;

    const stratR = periods.map((p) => p.ret);
    const topR = periods.map((p, i) => {
      const a = idxAt(p.date);
      const b = idxAt(dates[i + 1]!);
      return a && b ? b / a - 1 : 0;
    });
    const depR = periods.map((p) => depAt(p.date) / 12);
    const series = [{ date: dates[0]!, strategy: 100, top20: top20 ? 100 : null, deposit: 100 }];
    periods.forEach((_, i) => {
      const prev = series.at(-1)!;
      series.push({
        date: dates[i + 1]!,
        strategy: prev.strategy * (1 + stratR[i]!),
        top20: prev.top20 === null ? null : prev.top20 * (1 + topR[i]!),
        deposit: prev.deposit * (1 + depR[i]!),
      });
    });
    const round = (v: number) => Math.round(v * 100) / 100;
    const w = await writeJsonIfChanged(
      DATA_PATHS.backtest,
      {
        asOf,
        generatedAt: new Date().toISOString(),
        sample,
        profile: profile.id,
        costPerTrade: BACKTEST.costPerTrade,
        rebalance: 'monthly' as const,
        series: series.map((p) => ({
          date: p.date,
          strategy: round(p.strategy),
          top20: p.top20 === null ? null : round(p.top20),
          deposit: round(p.deposit),
        })),
        stats: {
          strategy: performanceStats(stratR),
          top20: top20 ? performanceStats(topR) : null,
          deposit: performanceStats(depR),
        },
        avgHoldings:
          periods.reduce((s, p) => s + Object.keys(p.holdings).length, 0) / periods.length,
        avgTurnover:
          periods.slice(1).reduce((s, p) => s + p.turnover, 0) / Math.max(1, periods.length - 1),
        lastHoldings: periods.at(-1)?.holdings ?? {},
      },
      backtestFile,
    );
    return { changed: w.changed, records: periods.length };
  },
});
