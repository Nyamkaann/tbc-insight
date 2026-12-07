/**
 * Долоо хоногийн тойм мэдээг бодит өгөгдлөөс загвар өгүүлбэрээр бичнэ (LLM биш, тоо бүр эх өгөгдлөөс):
 * mse.mn өдрийн арилжааны мэдээ (индекс, дүн, үнэлгээ), marketinfo.mn өдрийн бар (хувьцаа тус бүр),
 * Монголбанк (бодлогын хүү, ханш, хүү), ҮСХ (инфляц).
 */
import type {
  DepositRateFile,
  FxFile,
  InflationFile,
  MarketDay,
  PolicyRateFile,
  PriceBar,
  ReviewFile,
  ReviewSection,
  StockMetricsRow,
} from '../../src/lib/data/schemas';

export interface WeeklyInput {
  /** Даваа гараг */
  monday: string;
  days: readonly MarketDay[];
  top20: ReadonlyArray<{ d: string; value: number }>;
  bars: ReadonlyMap<string, readonly PriceBar[]>;
  names: Readonly<Record<string, string>>;
  metrics: ReadonlyMap<string, StockMetricsRow>;
  /** Жишээ санхүүтэй хувьцаа (онцлохоос хасна) */
  sampleFinancials: ReadonlySet<string>;
  policy: PolicyRateFile['changes'];
  cpi: InflationFile['monthly'];
  fx: FxFile['series'];
  deposit: DepositRateFile['monthly'];
  generatedAt: string;
}

export interface StockWeek {
  ticker: string;
  close: number;
  change: number;
  value: number;
  volume: number;
}

// ---------- формат ----------
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const dotDate = (d: string) => d.replaceAll('-', '.');
const pct = (x: number, digits = 2) => `${Math.abs(x * 100).toFixed(digits)}%`;
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${pct(x)}`;
const num = (n: number, digits = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** 4,000,000,000 → "4.00 тэрбум" (араас нь "төгрөг" залгана) */
export function amount(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `${num(n / 1e12)} их наяд`;
  if (a >= 1e9) return `${num(n / 1e9)} тэрбум`;
  if (a >= 1e6) return `${num(n / 1e6, 1)} сая`;
  return num(n, 0);
}
const moved = (x: number, up = 'өслөө', down = 'буурлаа') =>
  Math.abs(x) < 5e-5 ? 'өөрчлөгдсөнгүй' : `${pct(x)}-иар ${x > 0 ? up : down}`;
const label = (t: string, names: Readonly<Record<string, string>>) =>
  names[t] ? `${names[t]} (${t})` : t;

function lastOnOrBefore<T>(xs: readonly T[], date: string, key: (x: T) => string): T | null {
  let hit: T | null = null;
  for (const x of xs) if (key(x) <= date) hit = x;
  return hit;
}

/** Хувьцаа бүрийн долоо хоногийн өөрчлөлт: сүүлийн хаалт ÷ өмнөх долоо хоногийн хаалт (эсвэл эхний барын pc) */
export function stockWeeks(
  bars: ReadonlyMap<string, readonly PriceBar[]>,
  from: string,
  to: string,
): StockWeek[] {
  const out: StockWeek[] = [];
  for (const [ticker, bs] of bars) {
    const week = bs.filter((b) => b.d >= from && b.d <= to);
    if (!week.length) continue;
    const before = lastOnOrBefore(bs, addDays(from, -1), (b) => b.d);
    const base = before?.c ?? week[0]!.pc;
    if (!base) continue;
    const close = week.at(-1)!.c;
    out.push({
      ticker,
      close,
      change: close / base - 1,
      value: week.reduce((s, b) => s + b.val, 0),
      volume: week.reduce((s, b) => s + b.v, 0),
    });
  }
  return out;
}

const list = (xs: StockWeek[], names: Readonly<Record<string, string>>) =>
  xs.map((x) => `${label(x.ticker, names)} ${signed(x.change)}`).join(', ');

export function buildWeeklyReview(input: WeeklyInput): ReviewFile | null {
  const { monday, names } = input;
  const sunday = addDays(monday, 6);
  const week = input.days.filter((d) => d.date >= monday && d.date <= sunday);
  if (!week.length) return null;
  const last = week.at(-1)!;
  const prevDays = input.days.filter((d) => d.date < monday);
  const prevWeekLast = prevDays.at(-1) ?? null;
  const prevWeekDays = prevDays.filter((d) => d.date >= addDays(monday, -7));
  const from = week[0]!.date;
  const to = last.date;
  const sections: ReviewSection[] = [];
  const tickers = new Set<string>();

  // ---------- Хувьцааны зах зээл ----------
  const idxNow = lastOnOrBefore(input.top20, to, (p) => p.d);
  const idxPrev = prevWeekLast ? lastOnOrBefore(input.top20, prevWeekLast.date, (p) => p.d) : null;
  const idxChange = idxNow && idxPrev ? idxNow.value / idxPrev.value - 1 : null;
  const cap = lastOnOrBefore(
    week.filter((d) => d.marketCap),
    to,
    (d) => d.date,
  )?.marketCap;
  const capPrev = prevWeekLast?.marketCap ?? null;
  const eqTurnover = week.reduce((s, d) => s + (d.equity.turnover ?? 0), 0);
  const eqPrev = prevWeekDays.reduce((s, d) => s + (d.equity.turnover ?? 0), 0);
  const total = week.reduce((s, d) => s + (d.totalTurnover ?? 0), 0);

  const stocks = stockWeeks(input.bars, monday, sunday);
  const traded = stocks.filter((s) => s.value > 0);
  const valueSum = traded.reduce((s, x) => s + x.value, 0);
  const byValue = [...traded].sort((a, b) => b.value - a.value);
  const gainers = traded.filter((s) => s.change > 0).sort((a, b) => b.change - a.change);
  const losers = traded.filter((s) => s.change < 0).sort((a, b) => a.change - b.change);
  const leader = byValue[0];
  const share = leader && valueSum > 0 ? leader.value / valueSum : 0;

  const market: string[] = [];
  if (idxNow && idxChange !== null)
    market.push(
      `TOP-20 индекс долоо хоногийг ${num(idxNow.value)} нэгжээр хааж, өмнөх долоо хоногоос ${moved(idxChange)}.` +
        (cap
          ? ` Долоо хоногийн эцэст зах зээлийн үнэлгээ ${amount(cap)} төгрөг болов` +
            (capPrev ? ` (${signed(cap / capPrev - 1)}).` : '.')
          : ''),
    );
  market.push(
    `${week.length} арилжааны өдөрт хувьцааны энгийн арилжаагаар нийт ${amount(eqTurnover)} төгрөгийн арилжаа хийгдсэн` +
      (eqPrev > 0
        ? ` нь өмнөх долоо хоногоос ${moved(eqTurnover / eqPrev - 1, 'өссөн', 'буурсан')} үзүүлэлт юм.`
        : '.') +
      (total > 0
        ? ` Бонд, хөрөнгө оруулалтын сан, уул уурхайн бүтээгдэхүүн зэрэг бүх арилжааг оруулбал ${amount(total)} төгрөг байлаа.`
        : ''),
  );
  if (leader && valueSum > 0) {
    tickers.add(leader.ticker);
    market.push(
      `${label(leader.ticker, names)} хувьцаа ${amount(leader.value)} төгрөгийн үнийн дүнтэй ${num(leader.volume, 0)} ширхэг арилжаалагдаж, ` +
        `долоо хоногийн хувьцааны арилжааны ${pct(share, 1)}-ийг бүрдүүлэв. Хаалтын ханш ${num(leader.close)} төгрөг болж, ${moved(leader.change)}.`,
    );
  }
  if (gainers.length || losers.length) {
    for (const s of [...gainers.slice(0, 3), ...losers.slice(0, 3)]) tickers.add(s.ticker);
    market.push(
      (gainers.length ? `Өсөлтөөр ${list(gainers.slice(0, 3), names)} тэргүүлсэн` : '') +
        (gainers.length && losers.length ? ' бол ' : '') +
        (losers.length ? `${list(losers.slice(0, 3), names)} хамгийн их уналттай байв` : '') +
        `. Нийт ${traded.length} хувьцаа арилжаалагдсанаас ${gainers.length} нь өсөж, ${losers.length} нь буурсан.`,
    );
  } else {
    // Хувьцаа тус бүрийн түүх байхгүй долоо хоног: mse.mn-ийн өдрийн мэдээн дэх хамгийн их өөрчлөлтүүд
    const daily = week.flatMap((d) =>
      [...d.gainers, ...d.losers].map((m) => ({ ...m, date: d.date })),
    );
    const up = daily.filter((m) => m.changePct > 0).sort((a, b) => b.changePct - a.changePct);
    const down = daily.filter((m) => m.changePct < 0).sort((a, b) => a.changePct - b.changePct);
    const fmt = (xs: typeof daily) =>
      xs
        .slice(0, 3)
        .map(
          (m) => `${label(m.ticker, names)} ${signed(m.changePct)} (${dotDate(m.date).slice(5)})`,
        )
        .join(', ');
    if (up.length || down.length)
      market.push(
        'Өдрийн хамгийн их өөрчлөлтүүд: ' +
          [up.length && `өсөлт ${fmt(up)}`, down.length && `бууралт ${fmt(down)}`]
            .filter(Boolean)
            .join('; ') +
          '.',
      );
  }
  const marketTitle =
    leader && share >= 0.3
      ? `${label(leader.ticker, names)} долоо хоногийн хувьцааны арилжааны ${pct(share, 0)}-ийг дангаараа бүрдүүлэв`
      : idxChange !== null
        ? `TOP-20 индекс долоо хоногт ${moved(idxChange)}`
        : 'Хувьцааны зах зээл';
  sections.push({
    id: 'market',
    kicker: 'Хувьцааны зах зээл',
    title: marketTitle,
    paragraphs: market,
    ...(traded.length
      ? {
          table: {
            columns: ['Хувьцаа', 'Хаалт, ₮', 'Өөрчлөлт', 'Арилжаа, ₮'],
            rows: byValue
              .slice(0, 10)
              .map((s) => [s.ticker, num(s.close), signed(s.change), amount(s.value)]),
          },
        }
      : {}),
  });

  // ---------- Онцлох хувьцаа ----------
  const featured = gainers.find(
    (s) =>
      !input.sampleFinancials.has(s.ticker) &&
      s.value >= 10e6 &&
      (input.metrics.get(s.ticker)?.pe ?? input.metrics.get(s.ticker)?.pb) != null,
  );
  if (featured) {
    const m = input.metrics.get(featured.ticker)!;
    tickers.add(featured.ticker);
    const facts = [
      m.marketCap ? `зах зээлийн үнэлгээ ${amount(m.marketCap)} төгрөг` : null,
      m.pe ? `P/E ${m.pe.toFixed(1)}x` : null,
      m.pb ? `P/B ${m.pb.toFixed(1)}x` : null,
      m.roe !== null && m.roe !== undefined ? `ROE ${pct(m.roe, 1)}` : null,
      m.dividendYield ? `ногдол ашгийн өгөөж ${pct(m.dividendYield, 1)}` : null,
    ].filter(Boolean);
    sections.push({
      id: 'featured',
      kicker: 'Онцлох хувьцаа',
      title: label(featured.ticker, names),
      paragraphs: [
        `Долоо хоногийн эцэст хувьцааны ханш ${num(featured.close)} төгрөг болж ${moved(featured.change)}. ` +
          `Долоо хоногт ${amount(featured.value)} төгрөгийн арилжаа хийгдсэн.`,
        ...(facts.length
          ? [
              `Сүүлийн тайлангаар (${m.basis.ttm ?? m.basis.balance ?? '—'}) ${facts.join(', ')} байна.`,
            ]
          : []),
      ],
    });
  }

  // ---------- Макро ----------
  const macro: string[] = [];
  const pr = lastOnOrBefore(input.policy, to, (c) => c.effectiveFrom);
  const prPrev = pr
    ? lastOnOrBefore(input.policy, addDays(pr.effectiveFrom, -1), (c) => c.effectiveFrom)
    : null;
  if (pr) {
    const diff = prPrev ? pr.policyRate - prPrev.policyRate : 0;
    macro.push(
      `Монголбанкны бодлогын хүү ${pct(pr.policyRate, 1)} байна (сүүлийн шийдвэр ${dotDate(pr.effectiveFrom)}` +
        (prPrev
          ? Math.abs(diff) < 1e-9
            ? ', хэвээр хадгалсан).'
            : `, ${pct(Math.abs(diff), 1).replace('%', '')} нэгж хувиар ${diff > 0 ? 'өсгөсөн' : 'бууруулсан'}).`
          : ').'),
    );
  }
  const c = lastOnOrBefore(input.cpi, to.slice(0, 7), (p) => p.month);
  const cPrev = c ? input.cpi[input.cpi.indexOf(c) - 1] : undefined;
  if (c) {
    const m = Number(c.month.slice(5));
    macro.push(
      `${m}-р сард жилийн инфляц ${pct(c.yoy, 1)}` +
        (cPrev
          ? ` болж, өмнөх сарын ${pct(cPrev.yoy, 1)}-иас ${c.yoy >= cPrev.yoy ? 'өссөн' : 'буурсан'}`
          : '') +
        (c.coreYoy !== null ? `; суурь инфляц ${pct(c.coreYoy, 1)}` : '') +
        (c.ulaanbaatarYoy !== null ? `, Улаанбаатарт ${pct(c.ulaanbaatarYoy, 1)}` : '') +
        '.',
    );
  }
  const usd = lastOnOrBefore(
    input.fx.filter((p) => p.rates.USD),
    to,
    (p) => p.date,
  );
  const usdPrev = prevWeekLast
    ? lastOnOrBefore(
        input.fx.filter((p) => p.rates.USD),
        prevWeekLast.date,
        (p) => p.date,
      )
    : null;
  if (usd?.rates.USD) {
    const ch = usdPrev?.rates.USD ? usd.rates.USD / usdPrev.rates.USD - 1 : null;
    macro.push(
      `Ам.долларын албан ханш ${num(usd.rates.USD)} төгрөг` +
        (ch === null
          ? ' байна.'
          : Math.abs(ch) < 5e-5
            ? ' болж, долоо хоногт өөрчлөгдсөнгүй.'
            : ` болж, долоо хоногт төгрөг ${pct(ch)}-иар ${ch > 0 ? 'суларсан' : 'чангарсан'}.`),
    );
  }
  const dep = lastOnOrBefore(input.deposit, to.slice(0, 7), (p) => p.month);
  if (dep)
    macro.push(
      `Шинэ хадгаламжийн жигнэсэн дундаж хүү ${Number(dep.month.slice(5))}-р сард ${pct(dep.rate)} байлаа.`,
    );
  if (macro.length)
    sections.push({
      id: 'macro',
      kicker: 'Макро эдийн засаг',
      title:
        c && pr
          ? `Инфляц ${pct(c.yoy, 1)}, бодлогын хүү ${pct(pr.policyRate, 1)}`
          : 'Макро үзүүлэлт',
      paragraphs: macro,
    });

  const lead =
    sections
      .map((s) => s.title)
      .slice(0, 2)
      .join('. ') + '.';
  return {
    kind: 'weekly',
    id: monday,
    from,
    to,
    tradingDays: week.length,
    title: `Долоо хоногийн тойм (${dotDate(from)}–${dotDate(to)})`,
    lead,
    generatedAt: input.generatedAt,
    sections,
    tickers: [...tickers],
    sources: [
      { name: 'mse.mn өдрийн арилжааны мэдээ', url: last.sourceUrl },
      ...(traded.length
        ? [{ name: 'marketinfo.mn (хувьцааны ханш)', url: 'https://marketinfo.mn' }]
        : []),
      { name: 'Монголбанк, ҮСХ', url: 'https://www.mongolbank.mn' },
    ],
  };
}

/** YYYY-MM-DD → тухайн долоо хоногийн Даваа гараг */
export function mondayOf(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  const dow = (t.getUTCDay() + 6) % 7;
  return addDays(d, -dow);
}
