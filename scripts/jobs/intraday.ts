/**
 * Арилжааны цагаар ханш шинэчлэх job.
 * Эх сурвалж: marketinfo.mn-ийн нэвтрэлтгүй `/mse/trades`, `/data/company` (docs/data-sources.md §1a).
 * Зөвхөн quotes.json-ийг шинэчилнэ. Өдрийн бар нь арилжаа хаагдсаны дараа daily job-оор бичигдэнэ.
 */
import { HOLIDAYS, INTRADAY_WINDOW } from '../../config/market';
import { isWithinWindow } from '../../src/lib/core/market';
import { quotesFile, securitiesFile, type QuotesFile } from '../../src/lib/data/schemas';
import { fetchMiCompanies, fetchMiTrades } from '../sources/marketinfo/fetch';
import { buildQuotes, type MiCompanyFull, type MiTradeFull } from '../sources/marketinfo/prices';
import { createHttpClient } from '../lib/http';
import { readJson, writeJsonIfChanged } from '../lib/json-store';
import { log } from '../lib/logger';
import { DATA_PATHS } from '../lib/paths';

export type QuotesProvider = () => Promise<QuotesFile>;
const http = createHttpClient();
const marketinfo: QuotesProvider = async () => {
  const securities = (await readJson(DATA_PATHS.securities, securitiesFile))?.securities ?? [];
  const tickers = new Set(securities.filter((s) => s.kind === 'equity').map((s) => s.ticker));
  const trades = (await fetchMiTrades(http)) as MiTradeFull[];
  const companies = (await fetchMiCompanies(http)) as MiCompanyFull[];
  const q = buildQuotes(trades, companies, tickers, new Date().toISOString());
  if (q.quotes.length < 10) throw new Error(`marketinfo: ердөө ${q.quotes.length} ханш`);
  return q;
};
const providers: QuotesProvider[] = [marketinfo];

const force = process.argv.includes('--force');
if (!force && !isWithinWindow(new Date(), INTRADAY_WINDOW, HOLIDAYS)) {
  log.info('Арилжааны цаг биш. Зогслоо');
} else if (providers.length === 0) {
  log.warn(
    'Intraday ханшийн зөвшөөрөгдсөн эх сурвалж тохируулагдаагүй. quotes.json шинэчлэгдсэнгүй',
  );
} else {
  for (const provider of providers) {
    try {
      const data = await provider();
      const w = await writeJsonIfChanged(DATA_PATHS.quotes, data, quotesFile);
      log.info('quotes', { changed: w.changed, count: data.quotes.length });
      break;
    } catch (err) {
      log.error('quotes provider failed', { error: String(err) });
      process.exitCode = 1;
    }
  }
}
