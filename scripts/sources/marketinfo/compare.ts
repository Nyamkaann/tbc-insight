/**
 * marketinfo.mn-ийн нээлттэй хоёр endpoint-ийн өгөгдлийг mse.mn-ийн өдрийн арилжааны мэдээтэй тулгана.
 * ЗӨВХӨН ДОТООД ШАЛГАЛТ: marketinfo-ийн өгөгдлийг data/-д хадгалахгүй, сайтад нийтлэхгүй
 * (үйлчилгээний нөхцөл 2.9, 3.1; docs/data-sources.md). Нийтлэгдэх эх сурвалж нь mse.mn хэвээр.
 */
import type { TradingReport } from '../mse/trading-report';

/** service.marketinfo.mn/mse/trades мөр (ашигладаг талбарууд) */
export interface MiTrade {
  symbol: string;
  securityType?: string | null;
  mdSubOrderBookType?: string | null;
  closingPrice: number | null;
  previousClose: number | null;
  volume: number | null;
  turnover: number | null;
  mdEntryTime?: string | null;
}

/** service.marketinfo.mn/data/company мөр */
export interface MiCompany {
  symbol: string;
  closeDate?: string | null;
  closePrice?: number | null;
  marketCap?: number | null;
}

export interface MiDay {
  date: string | null;
  companies: number;
  turnover: number;
  volume: number;
  advancers: number;
  decliners: number;
  unchanged: number;
  /** changePct-ээр эрэмбэлсэн, бутархай */
  movers: Array<{ ticker: string; changePct: number }>;
  marketCap: number | null;
  marketCapDate: string | null;
}

/** "ADL-O-0000" → "ADL" */
export const baseTicker = (s: string) => s.replace(/-O-\d+$/, '').trim();

/** Улаанбаатарын цагаар (+08:00) огноо */
const ubDate = (iso: string) =>
  new Date(new Date(iso).getTime() + 8 * 3600_000).toISOString().slice(0, 10);

export function summarizeMarketinfo(trades: MiTrade[], companies: MiCompany[]): MiDay {
  const eq = trades.filter(
    (t) =>
      (t.securityType ?? 'CS') === 'CS' &&
      (t.mdSubOrderBookType ?? 'Regular') === 'Regular' &&
      (t.volume ?? 0) > 0 &&
      t.closingPrice != null &&
      t.previousClose != null &&
      t.previousClose > 0,
  );
  const movers = eq
    .map((t) => ({
      ticker: baseTicker(t.symbol),
      changePct: t.closingPrice! / t.previousClose! - 1,
    }))
    .sort((a, b) => b.changePct - a.changePct);
  const eps = 1e-9;
  const times = trades.map((t) => t.mdEntryTime).filter((t): t is string => !!t);
  const latest = times.length ? times.reduce((a, b) => (a > b ? a : b)) : null;

  const dates = companies.map((c) => c.closeDate?.slice(0, 10)).filter((d): d is string => !!d);
  const capDate = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
  const caps = companies.map((c) => c.marketCap ?? 0).filter((v) => v > 0);

  return {
    date: latest ? ubDate(latest) : null,
    companies: eq.length,
    turnover: eq.reduce((s, t) => s + (t.turnover ?? 0), 0),
    volume: eq.reduce((s, t) => s + (t.volume ?? 0), 0),
    advancers: movers.filter((m) => m.changePct > eps).length,
    decliners: movers.filter((m) => m.changePct < -eps).length,
    unchanged: movers.filter((m) => Math.abs(m.changePct) <= eps).length,
    movers,
    marketCap: caps.length ? caps.reduce((s, v) => s + v, 0) : null,
    marketCapDate: capDate,
  };
}

export interface Check {
  field: string;
  mse: string;
  marketinfo: string;
  ok: boolean;
}

const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)}%`;
const fmt = (x: number | null | undefined) =>
  x == null ? '—' : Math.round(x).toLocaleString('en-US');

/** Хүлцэл: тоо ширхэг яг таарах; дүн 0.5%; үнэлгээ 1%; хамгийн их өссөн/буурсан ±0.05 нэгж хувь */
export function compareDay(mse: TradingReport, mi: MiDay): Check[] {
  const out: Check[] = [];
  const exact = (field: string, a: number | null, b: number) =>
    out.push({ field, mse: fmt(a), marketinfo: fmt(b), ok: a === b });
  const rel = (field: string, a: number | null, b: number | null, tol: number) =>
    out.push({
      field,
      mse: fmt(a),
      marketinfo: fmt(b),
      ok: a != null && b != null && Math.abs(a - b) <= tol * Math.max(a, b),
    });

  exact('Арилжаалагдсан компани', mse.equity.companies, mi.companies);
  exact('Өссөн', mse.equity.advancers, mi.advancers);
  exact('Буурсан', mse.equity.decliners, mi.decliners);
  exact('Тогтвортой', mse.equity.unchanged, mi.unchanged);
  rel('Хувьцааны арилжааны дүн, ₮', mse.equity.turnover, mi.turnover, 0.005);
  rel('Арилжсан ширхэг', mse.equity.volume, mi.volume, 0.005);
  if (mi.marketCapDate === mse.date)
    rel('Зах зээлийн үнэлгээ, ₮', mse.marketCap, mi.marketCap, 0.01);

  const byTicker = new Map(mi.movers.map((m) => [m.ticker, m.changePct]));
  for (const m of [...mse.gainers, ...mse.losers]) {
    const v = byTicker.get(m.ticker);
    out.push({
      field: `${m.ticker} ханшийн өөрчлөлт`,
      mse: pct(m.changePct),
      marketinfo: v == null ? 'арилжаалагдаагүй' : pct(v),
      ok: v != null && Math.abs(v - m.changePct) <= 0.0005,
    });
  }
  // mse-ийн жагсаалт marketinfo-ийн хамгийн их өссөн/буурсан 3-тай ижил эсэх
  const top = (xs: Array<{ ticker: string }>) => xs.map((x) => x.ticker).join(', ');
  if (mse.gainers.length) {
    const miTop = mi.movers.slice(0, mse.gainers.length);
    out.push({
      field: 'Хамгийн их өссөн',
      mse: top(mse.gainers),
      marketinfo: top(miTop),
      ok: top(mse.gainers) === top(miTop),
    });
  }
  if (mse.losers.length) {
    const miBottom = [...mi.movers].reverse().slice(0, mse.losers.length);
    out.push({
      field: 'Хамгийн их буурсан',
      mse: top(mse.losers),
      marketinfo: top(miBottom),
      ok: top(mse.losers) === top(miBottom),
    });
  }
  return out;
}
