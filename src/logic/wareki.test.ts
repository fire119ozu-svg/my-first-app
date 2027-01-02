import { describe, expect, it } from 'vitest';
import { toWareki } from '../export/officialFormat';
import { fromWarekiParts, toWarekiParts } from './wareki';

describe('和暦', () => {
  it('西暦 ⇔ 和暦(元号の変わり目も)', () => {
    expect(toWarekiParts('2026-12-03')).toEqual({ era: 'R', year: 8, month: 12, day: 3 });
    expect(toWarekiParts('2019-04-30')).toEqual({ era: 'H', year: 31, month: 4, day: 30 });
    expect(toWarekiParts('2019-05-01')).toEqual({ era: 'R', year: 1, month: 5, day: 1 });
    expect(toWarekiParts('1989-01-07')).toEqual({ era: 'S', year: 64, month: 1, day: 7 });
    expect(fromWarekiParts({ era: 'H', year: 19, month: 3, day: 2 })).toBe('2007-03-02');
    expect(fromWarekiParts({ era: 'R', year: 8, month: 2, day: 30 })).toBeNull();
    expect(toWareki('2007-03-02')).toBe('平成19年3月2日');
    expect(toWareki('1985-06-01')).toBe('昭和60年6月1日');
    expect(toWareki('2019-05-01')).toBe('令和元年5月1日');
  });
});
