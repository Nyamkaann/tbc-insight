/**
 * mse.mn-ийн өдөр тутмын "АРИЛЖААНЫ МЭДЭЭ" (SSR `/news/<slug>`) задлах.
 *
 * Хувьцаа тус бүрийн ханш mse.mn-д зөвхөн robots-оор хаалттай `/api`-аас ирдэг тул (docs/data-sources.md §1)
 * зах зээлийн өдрийн хураангуйг эдгээр мэдээнээс авна: TOP-20 индекс, зах зээлийн үнэлгээ,
 * арилжааны дүн, өссөн/буурсан компанийн тоо, хамгийн их өссөн/буурсан хувьцаа.
 * 2014 оноос хойш бичвэрийн хэлбэр олон удаа өөрчлөгдсөн тул талбар бүр заавал биш.
 */
import { normalizeText, parseMnDate, parseNumber } from '../../../src/lib/core/normalize';
import { extractArticle } from './parse';

/** sitemap.xml → өдрийн арилжааны мэдээний URL ба lastmod (sitemap-ийн дарааллаар) */
export function parseTradingReportUrls(
  xml: string,
): Array<{ url: string; lastmod: string | null }> {
  const out: Array<{ url: string; lastmod: string | null }> = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = /<loc>([^<]+)<\/loc>/.exec(m[1]!)?.[1]?.trim();
    if (!loc || !isTradingReportUrl(loc)) continue;
    out.push({ url: loc, lastmod: /<lastmod>([^<]+)<\/lastmod>/.exec(m[1]!)?.[1] ?? null });
  }
  return out;
}

/** "...-ariljaany-medee[-N]", "...-trading-report". ЗГҮЦ-ны "ariljaany-medeelel" орохгүй */
export function isTradingReportUrl(url: string): boolean {
  return /\/news\/[^/]*(ariljaany-medee(?!l)|trading-report)/i.test(url);
}

export interface Mover {
  ticker: string;
  /** бутархай: 0.108 = +10.8% */
  changePct: number;
}

export interface IndexLevel {
  value: number;
  /** бутархай, тодорхойгүй бол null */
  changePct: number | null;
}

export interface TradingReport {
  /** Арилжааны өдөр (мэдээ нийтэлсэн өдрөөс өөр байж болно) */
  date: string;
  /** Мэдээ нийтэлсэн өдөр */
  publishedAt: string;
  /** Бүх үнэт цаас, бүтээгдэхүүний нийт арилжааны дүн, ₮ */
  totalTurnover: number | null;
  equity: {
    companies: number | null;
    turnover: number | null;
    volume: number | null;
    advancers: number | null;
    decliners: number | null;
    unchanged: number | null;
  };
  top20: IndexLevel | null;
  /** 2015–2017 оны мэдээнд TOP-20-ын оронд MSE ALL индекс гардаг */
  mseAll: IndexLevel | null;
  marketCap: number | null;
  gainers: Mover[];
  losers: Mover[];
}

export type TradingReportResult =
  { ok: true; value: TradingReport } | { ok: false; reason: 'not-report' | 'no-date' | 'no-data' };

const NUM = String.raw`(\d[\d\s.,]*\d|\d)`;
const UNIT = String.raw`(?:\s*(их\s*наяд|тэрбум|сая|мянга))?`;

/** `from`-оос хойших өгүүлбэрийн төгсгөл: тооны доторх цэг ("1.86", "404.00") тооцохгүй */
function sentenceEnd(text: string, from: number): number {
  const re = /\.(?!\d)/g;
  re.lastIndex = from;
  const m = re.exec(text);
  return m ? m.index + 1 : text.length;
}

function money(m: RegExpExecArray | null): number | null {
  if (!m) return null;
  const n = parseNumber(`${m[1]} ${m[2] ?? ''}`, { units: true });
  return n !== null && n > 0 ? Math.round(n * 100) / 100 : null;
}

function int(m: RegExpExecArray | null): number | null {
  if (!m) return null;
  const n = parseNumber(m[1]!);
  return n === null ? null : Math.round(n);
}

/**
 * Арилжааны өдөр: гарчгийн "M-Р САРЫН D" + нийтэлсэн он → их биеийн "YYYY оны M сарын D" → нийтэлсэн өдөр.
 * Гарчгийг түрүүлж авна: их биед өмнөх мэдээнээс хуулсан хуучин огноо үлдэх тохиолдол бий
 * (гарчиг "3-Р САРЫН 11", их бие "3 дугаар сарын 10", 2026-03-11-нд нийтэлсэн).
 */
export function extractTradeDate(title: string, body: string, publishedAt: string): string {
  const t = /(\d{1,2})\s*(?:-?р|-?\s*дугаар|-?\s*дүгээр)?\s*сары?н?\s*(\d{1,2})/i.exec(title);
  if (t) {
    let y = Number(publishedAt.slice(0, 4));
    const mo = Number(t[1]);
    // 1-р сарын эхээр өмнөх оны 12-р сарын мэдээ нийтлэгдэж болно
    if (mo > Number(publishedAt.slice(5, 7))) y -= 1;
    const d = parseMnDate(`${y} оны ${mo} сарын ${t[2]}`);
    if (d && d <= publishedAt) return d;
  }
  const inBody = parseMnDate(body.slice(0, 400));
  if (inBody && inBody <= publishedAt) return inBody;
  return publishedAt;
}

/**
 * Индексийн түвшин, өөрчлөлт. Дараалал янз бүр:
 *  "ТOП-20 индекс 0.55%-иар өсч, 68,412.01 нэгж болсон" · "TOP 20 индекс 20058.64 нэгж болж 1.86 хувиар өссөн"
 *  "ТОП-20 индекс 15,627.40 нэгж буюу 0.15 %-иар буурсан" · "MSE Top 20 index: -0.87%, 50,870.86 points"
 */
export function extractIndex(text: string, name: RegExp): IndexLevel | null {
  const at = text.search(name);
  if (at < 0) return null;
  const s = text.slice(at, Math.min(sentenceEnd(text, at), at + 300));
  const v = /(\d[\d,.\s]*\d)\s*(?:нэгж|points)/i.exec(s);
  const value = v ? parseNumber(v[1]!) : null;
  if (value === null || value <= 0) return null;
  let changePct: number | null = null;
  const en = /([+\-−]?\d+(?:[.,]\d+)?)\s*%\s*,/.exec(s);
  // "0.55%-иар өсч", "1.86 хувиар өссөн", "0.18% хувиар өсч", "-1.55% хувиар буурч" (тэмдэг давхар)
  const mn = /([+\-−]?)(\d+(?:[.,]\d+)?)\s*(?:%\S*\s*(?:хуви\S*\s*)?|хуви\S*\s*)(өс|буур)/i.exec(s);
  if (mn) {
    // Тодорхой "-" тэмдэг үгнээс давуу ("-0.28%-иар өсч" гэсэн алдаатай бичвэр бий)
    const down = mn[1] === '-' || mn[1] === '−' || (mn[1] !== '+' && /буур/i.test(mn[3]!));
    changePct = (parseNumber(mn[2]!)! / 100) * (down ? -1 : 1);
  } else if (en) changePct = parseNumber(en[1]!)! / 100;
  else if (/тогтвортой|өөрчлөгдөөгүй/i.test(s)) changePct = 0;
  return {
    value: Math.round(value * 100) / 100,
    changePct: changePct === null ? null : Math.round(changePct * 1e6) / 1e6,
  };
}

/** "(BUK +10.8%)", "(HBO+13.62%)", "(MMX\" +10.25%)", "(QPAY -13.03%)" */
export function extractMovers(text: string): { gainers: Mover[]; losers: Mover[] } {
  const gainers: Mover[] = [];
  const losers: Mover[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(
    /\b([A-Z][A-Z0-9]{1,5})["”'\s]*([+\-−])\s*(\d+(?:[.,]\d+)?)\s*%/g,
  )) {
    const ticker = m[1]!;
    if (seen.has(ticker)) continue;
    seen.add(ticker);
    const pct = (parseNumber(m[3]!)! / 100) * (m[2] === '+' ? 1 : -1);
    const mover = { ticker, changePct: Math.round(pct * 1e6) / 1e6 };
    (pct >= 0 ? gainers : losers).push(mover);
  }
  return { gainers, losers };
}

export function parseTradingReport(html: string): TradingReportResult {
  const { title, date, body } = extractArticle(html);
  if (!/арилжаа|trading\s*report/i.test(title)) return { ok: false, reason: 'not-report' };
  if (!date) return { ok: false, reason: 'no-date' };
  const text = normalizeText(body);

  // Хувьцааны арилжааны өгүүлбэр: "энгийн арилжаагаар 52 хувьцаат компанийн 683,921,095 төгрөгийн
  // үнийн дүн бүхий 646,884 ширхэг хувьцаа" | "18 хувьцаат компанийн нийт 11,276 ширхэг хувьцаа"
  const eqStart = text.search(/\d+\s*хувьцаат\s*компани/i);
  const eq = eqStart >= 0 ? text.slice(eqStart, sentenceEnd(text, eqStart)) : '';
  const equityTurnover =
    money(
      new RegExp(String.raw`компанийн\s*${NUM}${UNIT}\s*төгрөгийн\s*үнийн\s*дүн`, 'i').exec(eq),
    ) ?? money(new RegExp(String.raw`${NUM}${UNIT}\s*төгрөгийн\s*гүйлгээ`, 'i').exec(eq));

  const breadth = (word: string) =>
    int(
      new RegExp(
        String.raw`(\d+)\s*(?:хувьцаат\s*)?(?:компани|үнэт\s*цаас)\S*\s*(?:хувьцааны\s*)?ханш\s*${word}`,
        'i',
      ).exec(text),
    );

  const report: TradingReport = {
    date: extractTradeDate(title, text, date),
    publishedAt: date,
    totalTurnover:
      money(
        new RegExp(
          String.raw`нийт\s*${NUM}${UNIT}\s*төгрөгийн\s*үнийн\s*дүн\s*бүхий\s*арилжаа`,
          'i',
        ).exec(text),
      ) ??
      money(
        new RegExp(
          String.raw`өдөр\s*${NUM}${UNIT}\s*төгрөгийн\s*(?:үнийн\s*дүн\s*бүхий\s*[\d,.\s]*ширхэг\s*)?үнэт\s*цаас`,
          'i',
        ).exec(text),
      ) ??
      money(
        new RegExp(String.raw`үнэт\s*цаасыг\s*нийт\s*${NUM}${UNIT}\s*төгрөгөөр`, 'i').exec(text),
      ) ??
      money(/Total trade:\s*MNT\s*([\d,.]+)()/i.exec(text)),
    equity: {
      companies: int(/(\d+)\s*хувьцаат\s*компани/i.exec(eq)),
      turnover: equityTurnover,
      volume: int(/([\d][\d,.\s]*)\s*ширхэг\s*хувьцаа/i.exec(eq)),
      advancers: breadth('өс') ?? int(/Increased:\s*(\d+)/i.exec(text)),
      decliners: breadth('буур') ?? int(/Decreased:\s*(\d+)/i.exec(text)),
      unchanged: breadth('тогтвортой') ?? int(/Unchanged:\s*(\d+)/i.exec(text)),
    },
    top20: extractIndex(text, /[TТ][OО][PП][\s-]*20\b/i),
    mseAll: extractIndex(text, /MSE\s*ALL\s*индекс/i),
    marketCap: money(
      new RegExp(String.raw`зах\s*зээлийн\s*үнэлгээ\s*${NUM}${UNIT}\s*төгрөг`, 'i').exec(text),
    ),
    ...extractMovers(text),
  };

  const hasData =
    report.top20 !== null ||
    report.mseAll !== null ||
    report.totalTurnover !== null ||
    report.equity.turnover !== null;
  return hasData ? { ok: true, value: report } : { ok: false, reason: 'no-data' };
}

/**
 * `maxGapDays`-ээс урт завсрын дараах хамгийн сүүлийн тасралтгүй хэсэг. 2015–2017 онд мэдээнд TOP-20-ын
 * оронд MSE ALL гардаг тул TOP-20 цуваа 2015-02 → 2018-02 тасардаг. Завсрыг холбож зурвал худал өсөлт харагдана.
 */
export function latestContiguous<T extends { d: string }>(series: T[], maxGapDays = 90): T[] {
  let start = 0;
  for (let i = 1; i < series.length; i++) {
    const gap = (Date.parse(series[i]!.d) - Date.parse(series[i - 1]!.d)) / 86_400_000;
    if (gap > maxGapDays) start = i;
  }
  return series.slice(start);
}

/**
 * Индексийн цуваанаас тусгаарлагдсан огцом үсрэлтийг (бичвэрийн алдаа, буруу задлалт) хасна:
 * өмнөх ба дараах утгаас хоёуланд нь `maxJump`-аас их зөрүүтэй цэг.
 */
export function dropIndexSpikes<T extends { value: number }>(
  series: readonly T[],
  maxJump = 0.2,
): T[] {
  return series.filter((p, i) => {
    const prev = series[i - 1];
    const next = series[i + 1];
    if (!prev || !next) return true;
    const jump = (a: number, b: number) => Math.abs(a / b - 1) > maxJump;
    return !(jump(p.value, prev.value) && jump(p.value, next.value));
  });
}

/**
 * Мэдээнд бичсэн өөрчлөлтийн тэмдгийг индексийн түвшинтэй тулгах. Бичвэрт "буурч" гэж бичсэн ч
 * түвшин өссөн тохиолдол бий. Хэмжээ нь өмнөх өдрийн түвшнээс тооцоолсонтой таарч (±0.2 пп)
 * тэмдэг нь зөрвөл тооцоолсон тэмдгийг авна. Дунд нь мэдээ дутуу бол тооцоолсон нь олон өдрийнх тул хөндөхгүй.
 */
export function reconcileIndexSign<T extends { top20: IndexLevel | null }>(
  days: readonly T[],
): T[] {
  return days.map((d, i) => {
    const prev = days[i - 1]?.top20;
    const cur = d.top20;
    if (!prev || !cur || cur.changePct === null || cur.changePct === 0) return d;
    const calc = cur.value / prev.value - 1;
    const sameSize = Math.abs(Math.abs(calc) - Math.abs(cur.changePct)) <= 0.002;
    if (!sameSize || Math.sign(calc) === Math.sign(cur.changePct) || Math.abs(calc) < 1e-6)
      return d;
    return { ...d, top20: { ...cur, changePct: -cur.changePct } };
  });
}
