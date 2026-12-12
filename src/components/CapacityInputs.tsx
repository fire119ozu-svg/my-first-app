/**
 * 収容人員の入力(従業者等・その他(㎡割)に分けて入力し、その和を収容人員とする)。
 * - FloorCapacityInput:階ごとに入力し合計を表示
 * - TenantsInput:16項のテナントごとに名称・用途・階・床面積・収容人員を入力し、階ごとに自動で合計
 */
import { useId } from 'react';
import { USAGE_CATEGORIES } from '../data/usageCategories';
import { emptyTenant, readCapacity, type CapacitySummary, type FormErrors, type TenantForm } from '../logic/buildingForm';
import { floorLabel } from '../logic/floors';
import type { FloorKey, UsageCategory } from '../types/inspection';

/** テナントの用途として選べるもの(16項以降を除く) */
const TENANT_USAGES = USAGE_CATEGORIES.filter(
  (u) => !['16イ', '16ロ', '16の2', '16の3', '17', '18', '19', '20'].includes(u.code),
);

function TotalRow({ summary, note }: { summary: CapacitySummary; note?: string }) {
  return (
    <div className="capacity-total">
      <span>
        合計 <strong>{summary.total ?? '―'}</strong> 人
      </span>
      {note && <small>{note}</small>}
    </div>
  );
}

/** 収容人員が未入力のときの警告(任意入力。現場で聞き取って入力する) */
function MissingWarning({ summary }: { summary: CapacitySummary }) {
  if (summary.total !== null && summary.total > 0) return null;
  return (
    <p className="capacity-notice" role="status">
      収容人員が未入力です。現場で聞き取って入力してください(避難器具などの抽出・台帳に使います)。
    </p>
  );
}

function FallbackNotice({ fallback }: { fallback: number | null }) {
  if (fallback === null) return null;
  return (
    <p className="capacity-notice">
      以前は合計({fallback}人)のみ入力されていました。階ごとに入力してください。入力するまでは合計{fallback}人として扱います。
    </p>
  );
}

/** 内訳の無い以前のデータの合計(内訳を入力すると置き換わる) */
function LegacyHint({ legacy, staff, other }: { legacy: string; staff: string; other: string }) {
  if (!legacy.trim() || staff.trim() || other.trim()) return null;
  return <p className="capacity-legacy">以前の入力:合計 {legacy}人(内訳を入力すると置き換わります)</p>;
}

/** 内訳の和の表示 */
function PartsTotal({ staff, other, legacy }: { staff: string; other: string; legacy: string }) {
  const r = readCapacity(staff, other, legacy);
  return <span className="cap-sum">{r.invalid || r.total === null ? '―' : `${r.total}人`}</span>;
}

export function FloorCapacityInput(props: {
  floors: FloorKey[];
  staff: Record<FloorKey, string>;
  other: Record<FloorKey, string>;
  /** 内訳の無い以前のデータの合計 */
  legacy: Record<FloorKey, string>;
  errors: FormErrors;
  summary: CapacitySummary;
  fallback: number | null;
  onChange: (v: { staff: Record<FloorKey, string>; other: Record<FloorKey, string> }) => void;
}) {
  const { floors, staff, other, legacy, errors, summary, fallback, onChange } = props;
  return (
    <fieldset className={`field capacity-field${errors.capacity ? ' has-error' : ''}`}>
      <legend className="field-label">
        収容人員(階ごと)
      </legend>
      <p className="field-hint">令第1条の3により算定した人数。従業者等とその他(床面積による算定=㎡割、客席など)に分けて入力すると合計します(片方だけでも可)。</p>
      <FallbackNotice fallback={fallback} />
      {floors.length === 0 ? (
        <p className="muted small">地上階数・地下階数を入力すると、階ごとの入力欄が表示されます。</p>
      ) : (
        <div className="cap-grid">
          <div className="cap-row cap-head" aria-hidden="true">
            <span />
            <span>従業者等</span>
            <span>その他(㎡割)</span>
            <span>計</span>
          </div>
          {floors.map((f) => {
            const err = errors[`floor:${f}`];
            const s = staff[f] ?? '';
            const o = other[f] ?? '';
            return (
              <div key={f} className={`cap-item${err ? ' has-error' : ''}`}>
                <div className="cap-row">
                  <span className="floor-name">{floorLabel(f)}</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="item-field-input num"
                    aria-label={`${floorLabel(f)}の従業者等`}
                    value={s}
                    onChange={(e) => onChange({ staff: { ...staff, [f]: e.target.value }, other })}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    className="item-field-input num"
                    aria-label={`${floorLabel(f)}のその他(㎡割)`}
                    value={o}
                    onChange={(e) => onChange({ staff, other: { ...other, [f]: e.target.value } })}
                  />
                  <PartsTotal staff={s} other={o} legacy={legacy[f] ?? ''} />
                </div>
                <LegacyHint legacy={legacy[f] ?? ''} staff={s} other={o} />
              </div>
            );
          })}
        </div>
      )}
      <TotalRow summary={summary} />
      <MissingWarning summary={summary} />
      {Object.entries(errors)
        .filter(([k]) => k.startsWith('floor:') || k === 'capacity')
        .map(([k, m]) => (
          <p key={k} className="field-error">
            {m}
          </p>
        ))}
    </fieldset>
  );
}

function TenantCard(props: {
  index: number;
  tenant: TenantForm;
  floors: FloorKey[];
  errors: FormErrors;
  onChange: (t: TenantForm) => void;
  onRemove: () => void;
}) {
  const { index, tenant: t, floors, errors, onChange, onRemove } = props;
  const id = useId();
  const err = (k: string) => errors[`tenant:${t.id}:${k}`];
  const label = t.name.trim() || `テナント${index + 1}`;
  return (
    <div className="tenant-card">
      <div className="tenant-head">
        <input
          id={`${id}-name`}
          type="text"
          className="tenant-name"
          placeholder={`テナント${index + 1}の名称`}
          aria-label={`テナント${index + 1}の名称`}
          value={t.name}
          onChange={(e) => onChange({ ...t, name: e.target.value })}
        />
        <button type="button" className="inspector-remove" onClick={onRemove} aria-label={`${label}を削除`}>
          ×
        </button>
      </div>
      <div className="tenant-grid">
        <div className={err('usage') ? 'has-error' : ''}>
          <label className="sub-label" htmlFor={`${id}-usage`}>
            用途
          </label>
          <select
            id={`${id}-usage`}
            aria-label={`${label}の用途`}
            value={t.usage}
            onChange={(e) => onChange({ ...t, usage: e.target.value as UsageCategory | '' })}
          >
            <option value="">選択</option>
            {TENANT_USAGES.map((u) => (
              <option key={u.code} value={u.code}>
                {u.code}項 {u.label}
              </option>
            ))}
          </select>
        </div>
        <div className={err('floor') ? 'has-error' : ''}>
          <label className="sub-label" htmlFor={`${id}-floor`}>
            階
          </label>
          <select
            id={`${id}-floor`}
            aria-label={`${label}の階`}
            value={t.floor}
            onChange={(e) => onChange({ ...t, floor: e.target.value })}
          >
            <option value="">選択</option>
            {/* 階数を変更して存在しなくなった階も、選び直すまで表示する */}
            {t.floor && !floors.includes(t.floor) && <option value={t.floor}>{floorLabel(t.floor)}(範囲外)</option>}
            {floors.map((f) => (
              <option key={f} value={f}>
                {floorLabel(f)}
              </option>
            ))}
          </select>
        </div>
        <div className={err('area') ? 'has-error' : ''}>
          <label className="sub-label" htmlFor={`${id}-area`}>
            床面積
          </label>
          <div className="input-unit">
            <input
              id={`${id}-area`}
              type="text"
              inputMode="decimal"
              className="num"
              aria-label={`${label}の床面積`}
              value={t.area}
              onChange={(e) => onChange({ ...t, area: e.target.value })}
            />
            <span className="unit">㎡</span>
          </div>
        </div>
        <div className={err('capacity') ? 'has-error' : ''}>
          <label className="sub-label" htmlFor={`${id}-staff`}>
            従業者等
          </label>
          <div className="input-unit">
            <input
              id={`${id}-staff`}
              type="text"
              inputMode="numeric"
              className="num"
              aria-label={`${label}の従業者等`}
              value={t.staff}
              onChange={(e) => onChange({ ...t, staff: e.target.value })}
            />
            <span className="unit">人</span>
          </div>
        </div>
        <div className={err('capacity') ? 'has-error' : ''}>
          <label className="sub-label" htmlFor={`${id}-other`}>
            その他(㎡割)
          </label>
          <div className="input-unit">
            <input
              id={`${id}-other`}
              type="text"
              inputMode="numeric"
              className="num"
              aria-label={`${label}のその他(㎡割)`}
              value={t.other}
              onChange={(e) => onChange({ ...t, other: e.target.value })}
            />
            <span className="unit">人</span>
          </div>
        </div>
      </div>
      <p className="tenant-cap-total">
        収容人員 <PartsTotal staff={t.staff} other={t.other} legacy={t.capacity} />
      </p>
      <LegacyHint legacy={t.capacity} staff={t.staff} other={t.other} />
      {['usage', 'floor', 'area', 'capacity'].map(
        (k) =>
          err(k) && (
            <p key={k} className="field-error">
              {err(k)}
            </p>
          ),
      )}
    </div>
  );
}

export function TenantsInput(props: {
  tenants: TenantForm[];
  floors: FloorKey[];
  errors: FormErrors;
  summary: CapacitySummary;
  fallback: number | null;
  onChange: (t: TenantForm[]) => void;
}) {
  const { tenants, floors, errors, summary, fallback, onChange } = props;
  const usages = [...new Set(tenants.map((t) => t.usage).filter(Boolean))];
  const floorRows = floors.filter((f) => summary.byFloor[f] !== undefined);
  return (
    <fieldset className={`field tenants-field${errors.tenants || errors.capacity ? ' has-error' : ''}`}>
      <legend className="field-label">
        テナント<span className="required">必須</span>
      </legend>
      <p className="field-hint">複数階に入居するテナントは、階ごとに1行ずつ入力してください。共用部の人員は「共用部」として入力できます。</p>
      <FallbackNotice fallback={fallback} />
      {tenants.map((t, i) => (
        <TenantCard
          key={t.id}
          index={i}
          tenant={t}
          floors={floors}
          errors={errors}
          onChange={(v) => onChange(tenants.map((x) => (x.id === t.id ? v : x)))}
          onRemove={() => onChange(tenants.filter((x) => x.id !== t.id))}
        />
      ))}
      <button type="button" className="inspector-add" onClick={() => onChange([...tenants, emptyTenant()])}>
        ＋ テナントを追加
      </button>
      {errors.tenants && <p className="field-error">{errors.tenants}</p>}

      <div className="tenant-summary">
        <span className="sub-label">含まれる用途(自動)</span>
        <p>{usages.length ? usages.map((u) => `${u}項`).join('・') : '―'}</p>
        <span className="sub-label">階ごとの収容人員(自動)</span>
        {floorRows.length > 0 || summary.unassigned > 0 ? (
          <ul className="capacity-by-floor">
            {floorRows.map((f) => (
              <li key={f}>
                <span>{floorLabel(f)}</span>
                <span>{summary.byFloor[f]}人</span>
              </li>
            ))}
            {summary.unassigned > 0 && (
              <li className="muted">
                <span>階未設定</span>
                <span>{summary.unassigned}人</span>
              </li>
            )}
          </ul>
        ) : (
          <p>―</p>
        )}
        <TotalRow summary={summary} />
        <MissingWarning summary={summary} />
        {errors.capacity && <p className="field-error">{errors.capacity}</p>}
      </div>
    </fieldset>
  );
}

/** 各階の床面積(任意。地階を含む)。1階でも入力すると延べ面積はその合計になる */
export function FloorAreaInput(props: {
  floors: FloorKey[];
  values: Record<FloorKey, string>;
  /** 各階の用途(任意・自由記入) */
  uses: Record<FloorKey, string>;
  errors: FormErrors;
  total: number | null;
  onChange: (v: Record<FloorKey, string>) => void;
  onUsesChange: (v: Record<FloorKey, string>) => void;
}) {
  const { floors, values, uses, errors, total, onChange, onUsesChange } = props;
  const hasError = Object.keys(errors).some((k) => k.startsWith('floorArea:'));
  return (
    <fieldset className={`field capacity-field${hasError ? ' has-error' : ''}`}>
      <legend className="field-label">床面積・用途(階ごと・任意)</legend>
      <p className="field-hint">床面積を入力すると延べ面積は各階の合計になります。有効開口部の床面積や、地階の床面積による判定にも使います。用途は台帳の棟別の用途欄に書きます。</p>
      {floors.length === 0 ? (
        <p className="muted small">地上階数・地下階数を入力すると、階ごとの入力欄が表示されます。</p>
      ) : (
        <div className="floor-grid">
          {floors.map((f) => {
            const err = errors[`floorArea:${f}`];
            return (
              <div key={f} className={`floor-item${err ? ' has-error' : ''}`}>
                <label className={`floor-row${err ? ' has-error' : ''}`}>
                  <span className="floor-name">{floorLabel(f)}</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    className="item-field-input num"
                    aria-label={`${floorLabel(f)}の床面積`}
                    value={values[f] ?? ''}
                    onChange={(e) => onChange({ ...values, [f]: e.target.value })}
                  />
                  <span className="unit">㎡</span>
                </label>
                <label className="floor-row floor-use-row">
                  <span className="floor-use-label">用途</span>
                  <input
                    type="text"
                    className="item-field-input"
                    aria-label={`${floorLabel(f)}の用途`}
                    placeholder="例:事務所、倉庫"
                    value={uses[f] ?? ''}
                    onChange={(e) => onUsesChange({ ...uses, [f]: e.target.value })}
                  />
                  <span />
                </label>
              </div>
            );
          })}
        </div>
      )}
      <div className="capacity-total">
        <span>
          合計 <strong>{total === null ? '―' : total.toLocaleString('ja-JP')}</strong> ㎡
        </span>
      </div>
      {Object.entries(errors)
        .filter(([k]) => k.startsWith('floorArea:'))
        .map(([k, m]) => (
          <p key={k} className="field-error">
            {m}
          </p>
        ))}
    </fieldset>
  );
}
