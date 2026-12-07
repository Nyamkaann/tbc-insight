import { useEffect, useRef, useState } from 'react';
import type { QuotesFile, Quote } from '@/lib/data/schemas';
import { abbreviateMNT, arrow, direction, formatNumber, formatPercent } from '@/lib/format';
import DataFreshness from '@/components/ui/DataFreshness';
import SegmentedControl from '@/components/ui/SegmentedControl';

type View = 'gainers' | 'losers' | 'active';
const VIEWS = [
  { value: 'gainers', label: 'Өссөн' },
  { value: 'losers', label: 'Буурсан' },
  { value: 'active', label: 'Их арилжаалагдсан' },
] as const;
const POLL_MS = 60_000;

interface Props {
  initial: QuotesFile;
  url: string;
  names: Record<string, string>;
  basePath: string;
}

function select(quotes: readonly Quote[], view: View): Quote[] {
  const q = [...quotes];
  if (view === 'gainers')
    return q
      .filter((x) => (x.changePct ?? 0) > 0)
      .sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))
      .slice(0, 6);
  if (view === 'losers')
    return q
      .filter((x) => (x.changePct ?? 0) < 0)
      .sort((a, b) => (a.changePct ?? 0) - (b.changePct ?? 0))
      .slice(0, 6);
  return q.sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).slice(0, 6);
}

/** Live ханш: 60 сек тутам quotes.json-ийг дахин уншина (cache-busting query) */
export default function LiveMovers({ initial, url, names, basePath }: Props) {
  const [data, setData] = useState<QuotesFile>(initial);
  const [view, setView] = useState<View>('gainers');
  const [flash, setFlash] = useState<Record<string, 'up' | 'down'>>({});
  const prev = useRef<Map<string, number>>(new Map(initial.quotes.map((q) => [q.ticker, q.price])));

  useEffect(() => {
    let cancelled = false;
    async function poll() {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const next = (await res.json()) as QuotesFile;
        if (cancelled || !Array.isArray(next.quotes)) return;
        const changed: Record<string, 'up' | 'down'> = {};
        for (const q of next.quotes) {
          const p = prev.current.get(q.ticker);
          if (p !== undefined && p !== q.price) changed[q.ticker] = q.price > p ? 'up' : 'down';
          prev.current.set(q.ticker, q.price);
        }
        setData(next);
        setFlash(changed);
      } catch {
        /* сүлжээний алдаа: хуучин өгөгдлөөр үргэлжилнэ */
      }
    }
    const t = setInterval(poll, POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      cancelled = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [url]);

  const rows = select(data.quotes, view);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          label="Жагсаалт"
          options={VIEWS}
          value={view}
          onChange={setView}
          size="sm"
        />
        <DataFreshness asOf={data.asOf} market />
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">Энэ ангилалд хувьцаа алга</p>
      ) : (
        <ul className="divide-y divide-border" aria-live="polite">
          {rows.map((q) => {
            const dir = direction(q.changePct);
            const color = dir === 'up' ? 'text-up' : dir === 'down' ? 'text-down' : 'text-fg-muted';
            return (
              <li
                key={`${view}-${q.ticker}`}
                className={
                  flash[q.ticker] === 'up'
                    ? 'flash-up'
                    : flash[q.ticker] === 'down'
                      ? 'flash-down'
                      : ''
                }
              >
                <a
                  href={`${basePath}/stocks/${q.ticker}/`}
                  className="flex items-center gap-3 rounded-lg px-1 py-2.5 hover:bg-surface-hover"
                >
                  <span className="w-14 font-semibold">{q.ticker}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-fg-muted">
                    {names[q.ticker] ?? ''}
                  </span>
                  <span className="num text-sm">{formatNumber(q.price)}</span>
                  <span className={`num w-20 text-right text-sm font-medium ${color}`}>
                    <span aria-hidden="true" className="text-[0.7em]">
                      {arrow(dir)}
                    </span>{' '}
                    {formatPercent(q.changePct, { signed: true })}
                  </span>
                  {view === 'active' && (
                    <span className="num hidden w-28 text-right text-xs text-fg-muted sm:inline">
                      {abbreviateMNT(q.value)}
                    </span>
                  )}
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
