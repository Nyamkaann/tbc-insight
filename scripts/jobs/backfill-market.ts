/**
 * mse.mn-ийн өдрийн арилжааны мэдээг (2014 оноос, ~2,700 хуудас) нэг удаад олноор нь татах.
 * `pnpm backfill:market` (MSE_TRADING_MAX-аар хязгаар өөрчилнө, анхдагч 300).
 * ≤1 хүсэлт/сек тул 300 хуудас ≈ 6 минут. Дахин ажиллуулахад боловсруулаагүйгээс нь үргэлжилнэ.
 */
import { createHttpClient } from '../lib/http';
import { main } from '../lib/run-job';
import { taskTradingReports } from './tasks';

const http = createHttpClient();
await main('backfill', {
  market: () => taskTradingReports(http, { maxNew: Number(process.env.MSE_TRADING_MAX ?? 300) }),
});
