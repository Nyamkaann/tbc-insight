import { useEffect, useState } from 'react';
import { marketPhase, type MarketPhase } from '@/lib/core/market';
import holidays from '../../../config/holidays.json';

const SESSIONS = {
  auction: { start: '09:40', end: '10:00' },
  continuous: { start: '10:00', end: '13:00' },
  close: { start: '13:00', end: '13:05' },
};
const LABEL: Record<MarketPhase, { text: string; cls: string }> = {
  'pre-open': { text: 'Нээлтийн дуудлага худалдаа', cls: 'bg-warn-soft text-warn' },
  open: { text: 'Арилжаа явагдаж байна', cls: 'bg-up-soft text-up' },
  closing: { text: 'Хаалтын ханш тогтоож байна', cls: 'bg-warn-soft text-warn' },
  'after-hours': { text: 'Арилжаа хаагдсан', cls: 'bg-surface-strong text-fg-muted' },
  closed: { text: 'Арилжаа хаалттай', cls: 'bg-surface-strong text-fg-muted' },
};
const DAYS = holidays.holidays.map((h) => h.date);

/** Браузерийн одоогийн цагаар MSE-ийн төлөв (ULAT, баярын өдрийг тооцно). Минут тутам шинэчилнэ */
export default function MarketStatus() {
  const [phase, setPhase] = useState<MarketPhase | null>(null);
  useEffect(() => {
    const tick = () => setPhase(marketPhase(new Date(), DAYS, SESSIONS));
    tick();
    const t = setInterval(tick, 60_000);
    return () => clearInterval(t);
  }, []);
  if (!phase)
    return (
      <span className="inline-block h-7 w-64 rounded-full bg-surface-strong" aria-hidden="true" />
    );
  const l = LABEL[phase];
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold ${l.cls}`}
      role="status"
    >
      <span
        aria-hidden="true"
        className={`size-2 rounded-full ${phase === 'open' ? 'animate-pulse bg-up' : 'bg-current opacity-60'}`}
      />
      {l.text}
      <span className="font-normal">· 10:00–13:00</span>
    </span>
  );
}
