import { describe, expect, it } from 'vitest';
import {
  hhmmToMinutes,
  isMarketDataStale,
  isTradingDay,
  isWithinWindow,
  marketPhase,
  previousTradingDay,
  toUlatParts,
} from './market';

const holidays = ['2026-12-29', '2026-11-26'];
const sessions = {
  auction: { start: '09:40', end: '10:00' },
  continuous: { start: '10:00', end: '13:00' },
  close: { start: '13:00', end: '13:05' },
};
// ULAT = UTC+8
const ulat = (iso: string) => new Date(`${iso}+08:00`);

describe('toUlatParts', () => {
  it('shifts to UTC+8 across midnight', () => {
    expect(toUlatParts(new Date('2026-12-04T20:30:00Z'))).toEqual({
      date: '2026-12-05',
      minutes: 270,
      weekday: 6,
    });
  });
});

describe('hhmmToMinutes', () => {
  it('parses and validates', () => {
    expect(hhmmToMinutes('09:40')).toBe(580);
    expect(() => hhmmToMinutes('25:00')).toThrow();
    expect(() => hhmmToMinutes('9h')).toThrow();
  });
});

describe('isTradingDay', () => {
  it('excludes weekends and holidays', () => {
    expect(isTradingDay(ulat('2026-12-04T11:00:00'), holidays)).toBe(true); // Fri
    expect(isTradingDay(ulat('2026-12-05T11:00:00'), holidays)).toBe(false); // Sat
    expect(isTradingDay(ulat('2026-12-06T11:00:00'), holidays)).toBe(false); // Sun
    expect(isTradingDay(ulat('2026-12-29T11:00:00'), holidays)).toBe(false); // holiday
  });
});

describe('isWithinWindow', () => {
  const w = { start: '09:40', end: '13:10' };
  it('respects window bounds [start, end)', () => {
    expect(isWithinWindow(ulat('2026-12-04T09:39:00'), w, holidays)).toBe(false);
    expect(isWithinWindow(ulat('2026-12-04T09:40:00'), w, holidays)).toBe(true);
    expect(isWithinWindow(ulat('2026-12-04T13:09:59'), w, holidays)).toBe(true);
    expect(isWithinWindow(ulat('2026-12-04T13:10:00'), w, holidays)).toBe(false);
    expect(isWithinWindow(ulat('2026-12-05T11:00:00'), w, holidays)).toBe(false);
  });
});

describe('marketPhase', () => {
  it.each([
    ['2026-12-04T09:00:00', 'closed'],
    ['2026-12-04T09:45:00', 'pre-open'],
    ['2026-12-04T11:00:00', 'open'],
    ['2026-12-04T13:02:00', 'closing'],
    ['2026-12-04T15:00:00', 'after-hours'],
    ['2026-12-05T11:00:00', 'closed'],
  ] as const)('%s → %s', (t, phase) => {
    expect(marketPhase(ulat(t), holidays, sessions)).toBe(phase);
  });
});

describe('previousTradingDay', () => {
  it('skips weekends and holidays', () => {
    expect(previousTradingDay(ulat('2026-12-07T11:00:00'), holidays)).toBe('2026-12-04'); // Mon → Fri
    expect(previousTradingDay(ulat('2026-11-27T11:00:00'), holidays)).toBe('2026-11-25'); // after holiday
  });
  it('throws when nothing is found', () => {
    expect(() => previousTradingDay(ulat('2026-12-07T11:00:00'), holidays, 1)).toThrow();
  });
});

describe('isMarketDataStale', () => {
  const hours = { open: '09:40', closeEnd: '13:05' };
  // 2026-12-04 баасан, 13:05 ULAT хаалт
  const fridayClose = '2026-12-04T05:05:00.000Z';
  const at = (iso: string) => new Date(iso);

  it('treats Friday close data as fresh over the weekend', () => {
    expect(isMarketDataStale(fridayClose, at('2026-12-06T04:00:00Z'), [], hours, 30)).toBe(false);
    expect(isMarketDataStale(fridayClose, at('2026-12-07T01:30:00Z'), [], hours, 30)).toBe(false); // Даваа 09:30
  });

  it('is stale once the next session has run past the threshold', () => {
    expect(isMarketDataStale(fridayClose, at('2026-12-07T02:20:00Z'), [], hours, 30)).toBe(true); // Даваа 10:20
    expect(isMarketDataStale(fridayClose, at('2026-12-07T06:00:00Z'), [], hours, 30)).toBe(true); // Даваа 14:00
  });

  it('applies the threshold during trading hours', () => {
    const now = at('2026-12-07T03:00:00Z'); // 11:00
    expect(isMarketDataStale('2026-12-07T02:45:00Z', now, [], hours, 30)).toBe(false);
    expect(isMarketDataStale('2026-12-07T02:15:00Z', now, [], hours, 30)).toBe(true);
  });

  it('skips holidays when finding the last close', () => {
    // Даваа баяр бол Мягмар 09:00-д баасан гарагийн өгөгдөл хэвийн
    expect(
      isMarketDataStale(fridayClose, at('2026-12-08T01:00:00Z'), ['2026-12-07'], hours, 30),
    ).toBe(false);
  });

  it('flags invalid timestamps', () => {
    expect(isMarketDataStale('nope', at('2026-12-06T04:00:00Z'), [], hours, 30)).toBe(true);
  });
});
