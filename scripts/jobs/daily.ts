/** Өдөр бүр: ханш, үнэт цаасны жагсаалт, мэдээлэл ил тод болгол, ногдол ашгийн мэдээ, арилжааны мэдээ */
import { createHttpClient } from '../lib/http';
import { main } from '../lib/run-job';
import {
  taskDisclosures,
  taskDividends,
  taskFx,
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
});
