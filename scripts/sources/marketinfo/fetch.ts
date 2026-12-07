import { SOURCES } from '../../../config/sources';
import type { HttpClient } from '../../lib/http';
import type { MiCompany, MiTrade } from './compare';

const base = SOURCES.marketinfo.baseUrl;

/** Сүүлийн арилжааны өдрийн хувьцаа тус бүрийн арилжаа (нэвтрэлтгүй) */
export const fetchMiTrades = (http: HttpClient) => http.json<MiTrade[]>(`${base}/mse/trades`);

/** Компаниудын хаалтын ханш, зах зээлийн үнэлгээ (нэвтрэлтгүй) */
export const fetchMiCompanies = (http: HttpClient) =>
  http.json<MiCompany[]>(`${base}/data/company`);
