/**
 * Зөвшөөрөгдсөн эх сурвалжууд. scripts/lib/http.ts энд байхгүй host руу хүсэлт явуулахгүй,
 * `disallow` (robots.txt + эзэмшигчийн anti-scraping хамгаалалт) замд хүрвэл алдаа шиднэ.
 * Судалгаа: docs/data-sources.md
 */
export interface SourceConfig {
  id: string;
  name: string;
  host: string;
  baseUrl: string;
  /** Хүсэлт хоорондын хамгийн бага зай (мс). Техникийн даалгавар: ≤1 хүсэлт/сек */
  minIntervalMs: number;
  /** Хүсэлт явуулахыг хориглосон path prefix-үүд */
  disallow: readonly string[];
}

export const SOURCES = {
  mse: {
    id: 'mse',
    name: 'Монголын хөрөнгийн бирж',
    host: 'mse.mn',
    baseUrl: 'https://mse.mn',
    minIntervalMs: 1200,
    // robots.txt
    disallow: ['/api', '/_next', '/login'],
  },
  openMse: {
    id: 'openMse',
    name: 'MSE Open System',
    host: 'open.mse.mn',
    baseUrl: 'https://open.mse.mn',
    minIntervalMs: 1500,
    // robots.txt нь бүгдийг зөвшөөрдөг ч MSE_BOTBLOCK anti-scraping хамгаалалт /securities/-д идэвхтэй.
    // Эзэмшигчийн хүслийг хүндэтгэж эдгээр замд хандахгүй (docs/data-sources.md §1b).
    disallow: ['/securities', '/api'],
  },
  mongolbank: {
    id: 'mongolbank',
    name: 'Монголбанк',
    host: 'www.mongolbank.mn',
    baseUrl: 'https://www.mongolbank.mn',
    minIntervalMs: 1200,
    disallow: [],
  },
  statMongolbank: {
    id: 'statMongolbank',
    name: 'Монголбанк статистик',
    host: 'stat.mongolbank.mn',
    baseUrl: 'https://stat.mongolbank.mn',
    minIntervalMs: 1200,
    disallow: [],
  },
  marketinfo: {
    id: 'marketinfo',
    name: 'Marketinfo.mn',
    host: 'service.marketinfo.mn',
    baseUrl: 'https://service.marketinfo.mn',
    minIntervalMs: 2000,
    // ЗӨВХӨН ДОТООД ТУЛГАЛТ (scripts/jobs/verify-marketinfo.ts): нэвтрэлтгүй нээлттэй 2 endpoint-оос өөр
    // юманд хандахгүй, өгөгдлийг хадгалж, нийтлэхгүй. Үйлчилгээний нөхцөл 2.9, 3.1 (docs/data-sources.md).
    disallow: ['/payment', '/user', '/auth', '/admin', '/data/pack'],
  },
} as const satisfies Record<string, SourceConfig>;

export type SourceId = keyof typeof SOURCES;

export function userAgent(): string {
  const repo = process.env.GITHUB_REPOSITORY;
  const contact = repo ? `https://github.com/${repo}` : 'https://github.com/Nyamkaann/tbc-insight';
  return `MSE-Insight-Bot/1.0 (+${contact})`;
}
