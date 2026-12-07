/** Өдөр бүр: хувьцааны ханш (marketinfo.mn), үнэт цаасны жагсаалт, мэдээлэл ил тод болгол, ногдол ашгийн мэдээ, арилжааны мэдээ */
import { createHttpClient } from '../lib/http';
import { main } from '../lib/run-job';
import {
  taskDisclosures,
  taskDividends,
  taskFx,
  taskMarketinfoPrices,
  taskSecurities,
  taskTradingReports,
} from './tasks';

const http = createHttpClient();
await main('daily', {
  fx: () => taskFx(http),
  securities: () => taskSecurities(http),
  disclosures: () => taskDisclosures(http),
  dividends: () => taskDividends(http),
  market: () => taskTradingReports(http),
  prices: () => taskMarketinfoPrices(http),
});
