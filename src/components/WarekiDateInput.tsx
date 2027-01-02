import { useEffect, useState } from 'react';
import { ERAS, eraYears, fromWarekiParts, toWarekiParts, type Era } from '../logic/wareki';

interface Parts {
  era: Era['key'];
  year: string;
  month: string;
  day: string;
}

const toParts = (iso: string): Parts => {
  const p = toWarekiParts(iso);
  return p ? { era: p.era, year: String(p.year), month: String(p.month), day: String(p.day) } : { era: 'R', year: '', month: '', day: '' };
};

/**
 * 和暦で年月日を選ぶ(元号・年・月・日)。すべて選ぶと西暦の YYYY-MM-DD で onChange、欠けていれば ''
 * (届出年月日。2027年1月2日、利用者の指示)
 */
export function WarekiDateInput(props: { value: string; disabled?: boolean; label: string; onChange: (iso: string) => void }) {
  const { value, disabled, label, onChange } = props;
  const [parts, setParts] = useState<Parts>(() => toParts(value));
  // 外から値が変わったとき(別の記録など)に合わせる
  useEffect(() => {
    const cur = fromWarekiParts({ era: parts.era, year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) }) ?? '';
    if (value && value !== cur) setParts(toParts(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const set = (patch: Partial<Parts>) => {
    const next = { ...parts, ...patch };
    setParts(next);
    const iso = fromWarekiParts({ era: next.era, year: Number(next.year), month: Number(next.month), day: Number(next.day) });
    if ((iso ?? '') !== value) onChange(iso ?? '');
  };
  const years = eraYears(parts.era);
  const y = Number(parts.year);
  const era = ERAS.find((e) => e.key === parts.era)!;
  const days = y && parts.month ? new Date(era.start + y - 1, Number(parts.month), 0).getDate() : 31;
  return (
    <span className="wareki-input" role="group" aria-label={label}>
      <select aria-label={`${label}の元号`} value={parts.era} disabled={disabled} onChange={(e) => set({ era: e.target.value as Era['key'], year: '' })}>
        {ERAS.map((e) => (
          <option key={e.key} value={e.key}>
            {e.name}
          </option>
        ))}
      </select>
      <select aria-label={`${label}の年`} value={parts.year} disabled={disabled} onChange={(e) => set({ year: e.target.value })}>
        <option value="">-</option>
        {Array.from({ length: years }, (_, i) => i + 1)
          .reverse()
          .map((n) => (
            <option key={n} value={n}>
              {n === 1 ? '元' : n}
            </option>
          ))}
      </select>
      <span>年</span>
      <select aria-label={`${label}の月`} value={parts.month} disabled={disabled} onChange={(e) => set({ month: e.target.value })}>
        <option value="">-</option>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <span>月</span>
      <select aria-label={`${label}の日`} value={parts.day} disabled={disabled} onChange={(e) => set({ day: e.target.value })}>
        <option value="">-</option>
        {Array.from({ length: days }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <span>日</span>
    </span>
  );
}
