/**
 * marketinfo.mn-ийн өнөөдрийн арилжааг mse.mn-ийн тухайн өдрийн арилжааны мэдээтэй тулгана.
 * `pnpm verify:marketinfo`. mse.mn мэдээгээ ихэвчлэн 15:00–16:00-д гаргадаг тул түүнээс хойш ажиллуул.
 *
 * ЗӨВХӨН ДОТООД ШАЛГАЛТ: marketinfo-ийн өгөгдлийг файлд бичихгүй, CI-д ажиллуулахгүй, сайтад нийтлэхгүй.
 * Зөрүү гарвал exit code 1.
 */
import { marketDaysFile } from '../../src/lib/data/schemas';
import { createHttpClient } from '../lib/http';
import { readJson } from '../lib/json-store';
import { DATA_PATHS } from '../lib/paths';
import { compareDay, summarizeMarketinfo } from '../sources/marketinfo/compare';
import { fetchMiCompanies, fetchMiTrades } from '../sources/marketinfo/fetch';
import { fetchTradingReport, fetchTradingReportUrls } from '../sources/mse/fetch';
import type { TradingReport } from '../sources/mse/trading-report';

const http = createHttpClient();

const mi = summarizeMarketinfo(await fetchMiTrades(http), await fetchMiCompanies(http));
if (!mi.date) {
  console.error('marketinfo: арилжааны өгөгдөл хоосон байна');
  process.exit(1);
}
console.log(`marketinfo: ${mi.date}, ${mi.companies} компани (үнэлгээ ${mi.marketCapDate ?? '—'})`);

async function findMseReport(date: string): Promise<TradingReport | null> {
  const stored = await readJson(DATA_PATHS.marketDays, marketDaysFile);
  const hit = stored?.days.find((d) => d.date === date);
  if (hit) return hit;
  // data/-д байхгүй бол sitemap-аас тухайн өдөр/дараа өдөр шинэчлэгдсэн мэдээг шууд уншина (хадгалахгүй)
  const next = new Date(Date.parse(date) + 86_400_000).toISOString().slice(0, 10);
  const urls = (await fetchTradingReportUrls(http)).filter(
    (u) => u.lastmod?.startsWith(date) || u.lastmod?.startsWith(next),
  );
  for (const { url } of urls) {
    const r = await fetchTradingReport(http, url);
    if (r.ok && r.value.date === date) return r.value;
  }
  return null;
}

const mse = await findMseReport(mi.date);
if (!mse) {
  console.log(`mse.mn: ${mi.date}-ний арилжааны мэдээ хараахан гараагүй. Дараа дахин ажиллуул.`);
  process.exit(0);
}

const checks = compareDay(mse, mi);
const w = Math.max(...checks.map((c) => c.field.length));
for (const c of checks)
  console.log(
    `${c.ok ? '✓' : '✗'} ${c.field.padEnd(w)}  mse ${c.mse.padStart(20)}  marketinfo ${c.marketinfo}`,
  );
const bad = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - bad}/${checks.length} таарсан`);
process.exit(bad ? 1 : 0);
