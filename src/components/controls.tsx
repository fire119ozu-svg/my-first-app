/** フォーム部品(iPhoneでの片手操作を想定し、タップ領域を44px以上確保) */
import { useId, type ReactNode } from 'react';
import { joinName, splitName } from '../logic/personName';

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2 className="section-title">{title}</h2>
      <div className="section-body">{children}</div>
    </section>
  );
}

interface FieldProps {
  label: string;
  error?: string;
  required?: boolean;
  hint?: string;
  children: (id: string) => ReactNode;
}

export function Field({ label, error, required, hint, children }: FieldProps) {
  const id = useId();
  return (
    <div className={`field${error ? ' has-error' : ''}`}>
      <label htmlFor={id} className="field-label">
        {label}
        {required && <span className="required">必須</span>}
      </label>
      {children(id)}
      {hint && !error && <p className="field-hint">{hint}</p>}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

export function TextInput(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  required?: boolean;
  placeholder?: string;
  inputMode?: 'text' | 'tel';
  hint?: string;
}) {
  return (
    <Field label={props.label} error={props.error} required={props.required} hint={props.hint}>
      {(id) => (
        <input
          id={id}
          type={props.inputMode === 'tel' ? 'tel' : 'text'}
          inputMode={props.inputMode}
          value={props.value}
          placeholder={props.placeholder}
          onChange={(e) => props.onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function NumberInput(props: {
  label: string;
  unit: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  decimal?: boolean;
  hint?: string;
  /** 必須でない場合 true */
  optional?: boolean;
}) {
  return (
    <Field label={props.label} error={props.error} required={!props.optional} hint={props.hint}>
      {(id) => (
        <div className="input-unit">
          <input
            id={id}
            type="text"
            inputMode={props.decimal ? 'decimal' : 'numeric'}
            value={props.value}
            onChange={(e) => props.onChange(e.target.value)}
          />
          <span className="unit">{props.unit}</span>
        </div>
      )}
    </Field>
  );
}

export function Toggle(props: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span className="toggle-text">
        <span>{props.label}</span>
        {props.description && <small>{props.description}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    </label>
  );
}

export function ChipGroup<T extends string>(props: {
  options: { value: T; label: string }[];
  selected: T[];
  onChange: (v: T[]) => void;
  ariaLabel: string;
}) {
  const toggle = (v: T) =>
    props.onChange(
      props.selected.includes(v) ? props.selected.filter((s) => s !== v) : [...props.selected, v],
    );
  return (
    <div className="chips" role="group" aria-label={props.ariaLabel}>
      {props.options.map((o) => {
        const on = props.selected.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            className={`chip${on ? ' on' : ''}`}
            aria-pressed={on}
            onClick={() => toggle(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Segmented<T extends string>(props: {
  options: { value: T; label: string }[];
  value: T | undefined;
  onChange: (v: T) => void;
  ariaLabel: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={props.ariaLabel}>
      {props.options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={props.value === o.value}
          className={`seg seg-${o.value}${props.value === o.value ? ' on' : ''}`}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 社名・所属、役職、氏名(姓・名)の入力 */
export function PersonInput(props: {
  label: string;
  value: { org?: string; title: string; name: string };
  onChange: (v: { org?: string; title: string; name: string }) => void;
  titlePlaceholder?: string;
  orgPlaceholder?: string;
  hint?: string;
  /** 未入力の欄を黄色で示す(エラーにはしない。現場で確認するもの:利用者の指示) */
  highlightEmpty?: boolean;
}) {
  const id = useId();
  const missing = (v: string | undefined) => (props.highlightEmpty && !(v ?? '').trim() ? 'input-missing' : undefined);
  const allEmpty =
    props.highlightEmpty && ![props.value.org, props.value.title, props.value.name].some((v) => (v ?? '').trim());
  return (
    <fieldset className="field person-field">
      <legend className="field-label">{props.label}</legend>
      {props.hint && <p className="field-hint person-hint">{props.hint}</p>}
      {allEmpty && <p className="field-hint person-missing-note">未入力です(現場で確認して入力してください)</p>}
      <div className="person-org">
        <label htmlFor={`${id}-org`} className="sub-label">社名・所属</label>
        <input
          id={`${id}-org`}
          className={missing(props.value.org)}
          type="text"
          value={props.value.org ?? ''}
          placeholder={props.orgPlaceholder ?? '例:○○株式会社'}
          aria-label={`${props.label}の社名・所属`}
          onChange={(e) => props.onChange({ ...props.value, org: e.target.value })}
        />
      </div>
      <div className="person-row">
        <div>
          <label htmlFor={`${id}-title`} className="sub-label">役職</label>
          <input
            id={`${id}-title`}
            className={missing(props.value.title)}
            type="text"
            value={props.value.title}
            placeholder={props.titlePlaceholder}
            aria-label={`${props.label}の役職`}
            onChange={(e) => props.onChange({ ...props.value, title: e.target.value })}
          />
        </div>
      </div>
      <NameInputs
        label={props.label}
        value={props.value.name}
        highlightEmpty={props.highlightEmpty}
        onChange={(name) => props.onChange({ ...props.value, name })}
      />
    </fieldset>
  );
}

/**
 * 氏名の入力(姓・名の2つの欄)。保存は「姓　名」の1つの文字列(logic/personName.ts)。
 * 様式に姓と名の間を全角1字あけて書くため、欄を分ける(利用者の指示:2026年12月15日)
 */
export function NameInputs(props: { label: string; value: string; onChange: (v: string) => void; highlightEmpty?: boolean }) {
  const id = useId();
  const { family, given } = splitName(props.value);
  const missing = (v: string) => (props.highlightEmpty && !v.trim() ? 'input-missing' : undefined);
  return (
    <div className="name-pair">
      <div>
        <label htmlFor={`${id}-family`} className="sub-label">姓</label>
        <input
          id={`${id}-family`}
          className={missing(family)}
          type="text"
          value={family}
          placeholder="例:高知"
          aria-label={`${props.label}の姓`}
          autoComplete="off"
          onChange={(e) => props.onChange(joinName(e.target.value, given))}
        />
      </div>
      <div>
        <label htmlFor={`${id}-given`} className="sub-label">名</label>
        <input
          id={`${id}-given`}
          className={missing(given)}
          type="text"
          value={given}
          placeholder="例:太郎"
          aria-label={`${props.label}の名`}
          autoComplete="off"
          onChange={(e) => props.onChange(joinName(family, e.target.value))}
        />
      </div>
    </div>
  );
}
