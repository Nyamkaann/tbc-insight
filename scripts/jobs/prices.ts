/** Хувьцааны ханшийг (marketinfo.mn) дангаар нь татах: `pnpm scrape:prices` */
import { createHttpClient } from '../lib/http';
import { main } from '../lib/run-job';
import { taskMarketinfoPrices } from './tasks';

const http = createHttpClient();
await main('prices', { prices: () => taskMarketinfoPrices(http) });
