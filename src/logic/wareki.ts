/**
 * 和暦の年月日(届出年月日を和暦で選ぶ。2027年1月2日、利用者の指示)。保存は西暦の YYYY-MM-DD
 */
export interface Era {
  key: 'R' | 'H' | 'S';
  name: string;
  /** 元年の西暦 */
  start: number;
  /** 始まりの日(YYYY-MM-DD) */
  from: string;
}

/** 新しい順 */
export const ERAS: Era[] = [
  { key: 'R', name: '令和', start: 2019, from: '2019-05-01' },
  { key: 'H', name: '平成', start: 1989, from: '1989-01-08' },
  { key: 'S', name: '昭和', start: 1926, from: '1926-12-25' },
];

export interface WarekiParts {
  era: Era['key'];
  year: number;
  month: number;
  day: number;
}

/** 西暦の日付 → 和暦(該当する元号が無ければ null) */
export function toWarekiParts(iso: string): WarekiParts | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const era = ERAS.find((e) => iso.slice(0, 10) >= e.from);
  if (!era) return null;
  return { era: era.key, year: Number(m[1]) - era.start + 1, month: Number(m[2]), day: Number(m[3]) };
}

/** 和暦 → 西暦の日付(YYYY-MM-DD。存在しない日は null) */
export function fromWarekiParts(p: WarekiParts): string | null {
  const era = ERAS.find((e) => e.key === p.era);
  if (!era || p.year < 1 || p.month < 1 || p.month > 12 || p.day < 1) return null;
  const y = era.start + p.year - 1;
  if (p.day > new Date(y, p.month, 0).getDate()) return null;
  return `${y}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** 元号ごとに選べる年の数(令和は今年の次の年まで) */
export function eraYears(key: Era['key'], now = new Date()): number {
  if (key === 'S') return 64;
  if (key === 'H') return 31;
  return now.getFullYear() - 2019 + 2;
}
