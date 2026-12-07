import { useEffect, useState } from 'react';
import { formatTimeULAT, isStale, relativeTimeMn, STALE_MINUTES } from '@/lib/time';
import { isMarketDataStale } from '@/lib/core/market';
import { HOLIDAYS, SESSIONS } from '../../../config/market';

/** Арилжаа эхлэх (дуудлага худалдаа) ба хаалтын ханш тогтоож дуусах цаг */
const MARKET_HOURS = { open: SESSIONS[0]!.start, closeEnd: SESSIONS.at(-1)!.end };

interface Props {
  asOf: string | null | undefined;
  /** Хуучирсан гэж үзэх минут */
  staleAfter?: number;
  /** Дэлгэрэнгүй текст: "Сүүлд шинэчлэгдсэн: 10:35 (3 мин өмнө)" */
  verbose?: boolean;
  /**
   * Ханшийн өгөгдөл: арилжааны хуваарийг тооцно. Амралт, шөнө зэрэг арилжаагүй үед сүүлийн
   * хаалтын өгөгдлийг хуучирсан гэж үзэхгүй.
   */
  market?: boolean;
}

/** "Сүүлд шинэчлэгдсэн: HH:mm". Хуучирвал анхааруулна. 30 сек тутам дахин тооцно. */
export default function DataFreshness({
  asOf,
  staleAfter = STALE_MINUTES,
  verbose = true,
  market = false,
}: Props) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  if (!asOf) {
    return <span className="text-xs text-fg-muted">Шинэчлэгдсэн цаг тодорхойгүй</span>;
  }
  const stale = market
    ? isMarketDataStale(asOf, new Date(now), HOLIDAYS, MARKET_HOURS, staleAfter)
    : isStale(asOf, now, staleAfter);
  return (
    <span
      className={[
        'inline-flex items-center gap-1.5 text-xs',
        stale ? 'text-warn' : 'text-fg-muted',
      ].join(' ')}
      role={stale ? 'status' : undefined}
    >
      <span
        aria-hidden="true"
        className={['size-1.5 rounded-full', stale ? 'bg-warn' : 'bg-up'].join(' ')}
      />
      <span>
        {stale && <span className="font-medium">Хуучирсан өгөгдөл · </span>}
        Сүүлд шинэчлэгдсэн:{' '}
        <time dateTime={asOf} className="num">
          {formatTimeULAT(asOf)}
        </time>
        {verbose && <span> ({relativeTimeMn(asOf, now)})</span>}
      </span>
    </span>
  );
}
