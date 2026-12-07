/**
 * Багц бүрдүүлэх: pure функцууд. Browser дээр ажиллана.
 * Mean-variance optimization-ийг ашиглахгүй (MSE-д түүх богино, хөрвөх чадвар сул),
 * оронд нь оноонд суурилсан сонголт + хязгаарлалттай жин.
 */
import type { LiquidityThresholds } from './metrics';
import { compositeScore, strongFactors, type Factor, type FactorWeights } from './scoring';

export interface Candidate {
  ticker: string;
  name: string;
  sector: string | null;
  price: number | null;
  avgValue30: number | null;
  tradedDaysPct90: number | null;
  factors: Record<Factor, number>;
}

export interface Constraints {
  maxWeight: number;
  maxSectorWeight: number;
  minStocks: number;
  maxStocks: number;
}

export interface PortfolioRequest {
  weights: FactorWeights;
  liquidity: LiquidityThresholds;
  constraints: Constraints;
  excludeSectors?: readonly string[];
}

export interface Pick {
  ticker: string;
  name: string;
  sector: string;
  score: number;
  weight: number;
  reasons: Factor[];
}

export interface PortfolioResult {
  picks: Pick[];
  warnings: string[];
  eligibleCount: number;
}

const UNKNOWN_SECTOR = 'Тодорхойгүй';

/** Оноонд пропорциональ жинг хувьцаа/салбарын дээд хязгаараар тайрч, илүүг бусдад тараана */
export function capWeights(
  items: ReadonlyArray<{ id: string; group: string; raw: number }>,
  maxWeight: number,
  maxGroupWeight: number,
  iterations = 100,
): Map<string, number> {
  const total = items.reduce((s, x) => s + Math.max(x.raw, 0), 0);
  const w = new Map(
    items.map((x) => [x.id, total > 0 ? Math.max(x.raw, 0) / total : 1 / items.length]),
  );
  for (let it = 0; it < iterations; it++) {
    let excess = 0;
    const capped = new Set<string>();
    // Хувьцааны хязгаар
    for (const x of items) {
      const v = w.get(x.id)!;
      if (v >= maxWeight - 1e-12) {
        excess += v - maxWeight;
        w.set(x.id, maxWeight);
        capped.add(x.id);
      }
    }
    // Салбарын хязгаар
    const groups = new Map<string, string[]>();
    for (const x of items)
      (groups.get(x.group) ?? groups.set(x.group, []).get(x.group)!).push(x.id);
    for (const ids of groups.values()) {
      const gw = ids.reduce((s, id) => s + w.get(id)!, 0);
      if (gw > maxGroupWeight + 1e-12) {
        const f = maxGroupWeight / gw;
        for (const id of ids) {
          excess += w.get(id)! * (1 - f);
          w.set(id, w.get(id)! * f);
          capped.add(id);
        }
      } else if (gw >= maxGroupWeight - 1e-12) ids.forEach((id) => capped.add(id));
    }
    if (excess < 1e-9) break;
    const free = items.filter((x) => !capped.has(x.id));
    const freeTotal = free.reduce((s, x) => s + w.get(x.id)!, 0);
    if (free.length === 0) break; // хязгаарлалт биелэх боломжгүй
    for (const x of free)
      w.set(
        x.id,
        w.get(x.id)! + (freeTotal > 0 ? (excess * w.get(x.id)!) / freeTotal : excess / free.length),
      );
  }
  return w;
}

export function buildPortfolio(
  candidates: readonly Candidate[],
  req: PortfolioRequest,
): PortfolioResult {
  const { constraints: c, liquidity: liq } = req;
  const warnings: string[] = [];
  const excluded = new Set(req.excludeSectors ?? []);
  const eligible = candidates
    .filter((x) => x.price !== null && x.price > 0)
    .filter((x) => !excluded.has(x.sector ?? UNKNOWN_SECTOR))
    // null = бодит ханшийн түүх хараахан бүрдээгүй (хөрвөх чадвар тодорхойгүй): хасахгүй, анхааруулна
    .filter(
      (x) =>
        (x.avgValue30 === null && x.tradedDaysPct90 === null) ||
        ((x.avgValue30 ?? 0) >= liq.minAvgValue30 &&
          (x.tradedDaysPct90 ?? 0) >= liq.minTradedDaysPct90),
    )
    .map((x) => ({ ...x, score: compositeScore(x.factors, req.weights) }))
    .sort((a, b) => b.score - a.score || a.ticker.localeCompare(b.ticker));
  if (eligible.some((x) => x.avgValue30 === null && x.tradedDaysPct90 === null))
    warnings.push(
      'Зарим хувьцааны хөрвөх чадварыг тооцох ханшийн түүх хараахан бүрдээгүй тул хөрвөх чадварын шүүлтүүрийг тэдгээрт түр хэрэглээгүй.',
    );

  // Салбар тус бүрээс хэт олныг сонгохгүй (салбарын 40%-ийн хязгаарт багтах)
  const perSector = Math.max(1, Math.floor(c.maxSectorWeight / (1 / c.maxStocks)));
  const chosen: typeof eligible = [];
  const sectorCount = new Map<string, number>();
  for (const x of eligible) {
    if (chosen.length >= c.maxStocks) break;
    const s = x.sector ?? UNKNOWN_SECTOR;
    if ((sectorCount.get(s) ?? 0) >= perSector) continue;
    chosen.push(x);
    sectorCount.set(s, (sectorCount.get(s) ?? 0) + 1);
  }

  if (chosen.length < c.minStocks) {
    warnings.push(
      `Шалгуурт тэнцсэн хувьцаа ${chosen.length} байна (хамгийн багадаа ${c.minStocks}). Хөрвөх чадварын босго эсвэл хассан салбараа өөрчилнө үү.`,
    );
    return { picks: [], warnings, eligibleCount: eligible.length };
  }
  if (sectorCount.size * c.maxSectorWeight < 1 - 1e-9) {
    warnings.push(
      `Зөвхөн ${sectorCount.size} салбар байгаа тул салбарын ${Math.round(c.maxSectorWeight * 100)}%-ийн хязгаарыг бүрэн хангах боломжгүй.`,
    );
  }

  const weights = capWeights(
    chosen.map((x) => ({ id: x.ticker, group: x.sector ?? UNKNOWN_SECTOR, raw: x.score })),
    c.maxWeight,
    c.maxSectorWeight,
  );
  const picks: Pick[] = chosen.map((x) => ({
    ticker: x.ticker,
    name: x.name,
    sector: x.sector ?? UNKNOWN_SECTOR,
    score: x.score,
    weight: weights.get(x.ticker)!,
    reasons: strongFactors(x.factors),
  }));
  return { picks, warnings, eligibleCount: eligible.length };
}

export interface Allocation {
  ticker: string;
  shares: number;
  price: number;
  amount: number;
  targetWeight: number;
  actualWeight: number;
}

/**
 * Хөрөнгө оруулах дүнг бодит ширхэг болгох: эхлээд доош нь бүхэлчилж,
 * үлдэгдлээр зорилтот жингээс хамгийн их дутсан хувьцаанаас 1 ширхэгээр нэмнэ.
 */
export function allocateShares(
  picks: ReadonlyArray<{ ticker: string; weight: number }>,
  prices: Record<string, number>,
  amount: number,
): { allocations: Allocation[]; cash: number } {
  const rows = picks.map((p) => {
    const price = prices[p.ticker]!;
    const shares = Math.floor((p.weight * amount) / price);
    return { ticker: p.ticker, price, shares, targetWeight: p.weight };
  });
  let cash = amount - rows.reduce((s, r) => s + r.shares * r.price, 0);
  for (let guard = 0; guard < 10_000; guard++) {
    const candidates = rows.filter((r) => r.price <= cash + 1e-9);
    if (!candidates.length) break;
    const best = candidates.sort(
      (a, b) =>
        b.targetWeight * amount -
        b.shares * b.price -
        (a.targetWeight * amount - a.shares * a.price),
    )[0]!;
    // Зорилтоос хэт давахгүй: нэмсний дараах илүүдэл нь үнийн хагасаас их бол зогсоно
    if (best.shares * best.price + best.price - best.targetWeight * amount > best.price / 2) break;
    best.shares++;
    cash -= best.price;
  }
  const allocations = rows.map((r) => ({
    ticker: r.ticker,
    shares: r.shares,
    price: r.price,
    amount: r.shares * r.price,
    targetWeight: r.targetWeight,
    actualWeight: amount > 0 ? (r.shares * r.price) / amount : 0,
  }));
  return { allocations, cash: Math.round(cash * 100) / 100 };
}
