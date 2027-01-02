import { useId } from 'react';
import { USAGE_CODES } from '../data/siteCodes';
import { loadSiteCodeLists, type CodeEntry } from '../storage/siteCodeLists';
import type { SiteNumber } from '../types/inspection';

/**
 * 台帳表の敷地番号(署所-項-地区-番号)の入力(試験版:2027年1月2日、利用者の指示)。
 * 署所・地区は案件一覧で取り込んだ一覧から選ぶ(取り込む前は番号を手で入力)。
 * 項は一覧から選ぶ(未選択なら1棟目の用途から選んだ番号を使う)。番号は3桁(足りない桁は保存時に0で埋める)
 */
export function SiteNumberInput(props: { value: SiteNumber; suggestedUsage: string; onChange: (v: SiteNumber) => void }) {
  const { value, suggestedUsage, onChange } = props;
  const id = useId();
  const lists = loadSiteCodeLists();
  const set = (patch: Partial<SiteNumber>) => onChange({ ...value, ...patch });
  return (
    <fieldset className="field site-number">
      <legend className="field-label">敷地番号(署所-項-地区-番号)</legend>
      <p className="field-hint">
        台帳表の右上の欄に記載します。
        {lists.offices.length + lists.districts.length === 0 && '署所・地区は、案件一覧の「署所・地区の一覧を取り込む」で一覧を取り込むと選べます。'}
      </p>
      <div className="site-number-grid">
        <CodeSelect id={`${id}-office`} label="署所" list={lists.offices} value={value.office} onChange={(office) => set({ office })} />
        <label className="sub-label" htmlFor={`${id}-usage`}>
          項
        </label>
        <select id={`${id}-usage`} value={value.usage || suggestedUsage} onChange={(e) => set({ usage: e.target.value })}>
          <option value="">未選択</option>
          {value.usage && !USAGE_CODES.some(([c]) => c === value.usage) && <option value={value.usage}>{value.usage}</option>}
          {USAGE_CODES.map(([code, label]) => (
            <option key={code} value={code}>
              {code} {label}
            </option>
          ))}
        </select>
        <CodeSelect id={`${id}-district`} label="地区" list={lists.districts} value={value.district} onChange={(district) => set({ district })} />
        <label className="sub-label" htmlFor={`${id}-number`}>
          番号
        </label>
        <input
          id={`${id}-number`}
          type="text"
          inputMode="numeric"
          placeholder="3桁(例:012)"
          value={value.number}
          onChange={(e) => set({ number: e.target.value })}
        />
      </div>
      {!value.usage && suggestedUsage && <p className="field-hint">項は1棟目の用途から選んでいます(6項ロ・ハは細かい区分を選び直してください)。</p>}
    </fieldset>
  );
}

/** 一覧があれば選ぶ、無ければ番号を手で入力 */
function CodeSelect(props: { id: string; label: string; list: CodeEntry[]; value: string; onChange: (v: string) => void }) {
  const { id, label, list, value, onChange } = props;
  return (
    <>
      <label className="sub-label" htmlFor={id}>
        {label}
      </label>
      {list.length ? (
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">未選択</option>
          {value && !list.some((x) => x.code === value) && <option value={value}>{value}(一覧に無い番号)</option>}
          {list.map((x) => (
            <option key={x.code} value={x.code}>
              {x.code} {x.name}
            </option>
          ))}
        </select>
      ) : (
        <input id={id} type="text" inputMode="numeric" placeholder="番号" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </>
  );
}
