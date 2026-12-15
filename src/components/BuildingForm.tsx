import { EQUIPMENT_OPTIONS, FACILITY_OPTIONS, NOTIFICATION_OPTIONS, NOTIFICATION_STATUS_OPTIONS, STRUCTURE_OPTIONS } from '../data/labels';
import { USAGE_CATEGORIES } from '../data/usageCategories';
import {
  emptyTenant,
  formFloorKeys,
  summarizeCapacity,
  summarizeFloorArea,
  type BuildingFormState,
  type FormErrors,
  type RenovationForm,
} from '../logic/buildingForm';
import { isCompositeUsage } from '../logic/extractChecklist';
import { parseNumber } from '../logic/number';
import { renovationPhotoKey } from '../logic/inspectionCase';
import { floorLabel } from '../logic/floors';
import { windowlessFloors, type OpeningRecordForm } from '../logic/openings';
import type { BuildingStructure, UsageCategory } from '../types/inspection';
import { FloorAreaInput, FloorCapacityInput, TenantsInput } from './CapacityInputs';
import { ChipGroup, Field, NumberInput, Section, Segmented, TextInput, Toggle } from './controls';
import { OpeningRecordsInput } from './OpeningRecordsInput';
import { useState } from 'react';
import { withCaption, withoutPhoto, type FormPhotoHandlers } from './formPhotos';
import { PhotoStrip } from './PhotoStrip';

const RENOVATION_OPTIONS: { value: 'yes' | 'no'; label: string }[] = [
  { value: 'yes', label: '有' },
  { value: 'no', label: '無' },
];

interface Props {
  form: BuildingFormState;
  errors: FormErrors;
  onChange: (next: BuildingFormState) => void;
  photos: FormPhotoHandlers;
  /** 棟の見出し(例:A棟) */
  title: string;
  /** 各種届出の状況を入力するか(1棟目のみ。2棟目以降は入力不要:利用者の指示 2026年12月12日) */
  showNotifications?: boolean;
}

/** 規模の欄にある入力の検証エラー(あれば規模を閉じない) */
const SCALE_ERROR = /^(totalFloorArea|floorsAbove|floorsBelow|height|tenants$|tenant:|floorArea:|floor:)/;

/** 閉じたときに見出しの下に出す規模の要約(例:延べ8,725.9㎡・地上10階・地下1階・収容320人) */
function summarizeScale(form: BuildingFormState, areaTotal: number | null, capacity: number | null): string {
  const area = areaTotal ?? parseNumber(form.totalFloorArea);
  const above = form.floorsAbove.trim();
  const below = form.floorsBelow.trim();
  return [
    area !== null ? `延べ${area.toLocaleString('ja-JP')}㎡` : '延べ面積 未入力',
    above ? `地上${above}階` + (below && parseNumber(below) ? `・地下${below}階` : '') : '階数 未入力',
    capacity ? `収容${capacity.toLocaleString('ja-JP')}人` : '収容人員 未入力',
  ].join('・');
}

/** 1棟ぶんの入力(用途・増改築・規模・構造・設備・届出) */
export function BuildingForm({ form, errors, onChange, photos, title, showNotifications = true }: Props) {
  const set = <K extends keyof BuildingFormState>(key: K, value: BuildingFormState[K]) =>
    onChange({ ...form, [key]: value });
  const reno = form.renovation;
  const setReno = (patch: Partial<RenovationForm>) => set('renovation', { ...reno, ...patch });
  const composite = !!form.usage && isCompositeUsage(form.usage);
  const floors = formFloorKeys(form);
  const summary = summarizeCapacity(form);
  const areas = summarizeFloorArea(form);
  const windowless = windowlessFloors(form.openingRecords);
  const renovationKey = renovationPhotoKey(form.id);
  // 規模は折りたためる(利用者の指示:2026年12月15日)。階数が未入力の新しい棟は開いておき、入力に不備があるときは閉じない
  const [scaleOpen, setScaleOpen] = useState(() => !form.floorsAbove.trim());
  const scaleError = Object.keys(errors).some((k) => SCALE_ERROR.test(k));
  const scaleShown = scaleOpen || scaleError;
  const scaleSummary = summarizeScale(form, areas.total, summary.total);

  /** 有効開口部の記録で無窓階と判定される階が新たに出たら「無窓階あり」をオンにする(オフは手動のみ) */
  const setOpeningRecords = (openingRecords: OpeningRecordForm[]) => {
    const becameWindowless = windowless.length === 0 && windowlessFloors(openingRecords).length > 0;
    onChange({ ...form, openingRecords, hasWindowlessFloor: form.hasWindowlessFloor || becameWindowless });
  };

  return (
    <form className="building-form" onSubmit={(e) => e.preventDefault()} noValidate>
      <Section title={`${title}の用途`}>
        <TextInput label="棟名" value={form.label} onChange={(v) => set('label', v)} placeholder="例:A棟、本館(1棟のみなら空欄可)" />
        <Field label="用途(令別表第一)" required error={errors.usage}>
          {(id) => (
            <select
              id={id}
              value={form.usage}
              onChange={(e) => {
                const usage = e.target.value as UsageCategory | '';
                // 16項に切り替えたら、テナントの入力欄を1行用意する
                const tenants = usage && isCompositeUsage(usage) && form.tenants.length === 0 ? [emptyTenant()] : form.tenants;
                onChange({ ...form, usage, tenants });
              }}
            >
              <option value="">選択してください</option>
              {USAGE_CATEGORIES.map((u) => (
                <option key={u.code} value={u.code}>
                  {u.code}項 {u.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        {composite && <p className="field-hint usage-hint">含まれる用途は、下の「規模」で入力するテナントの用途から自動で設定されます。</p>}

        <div className="field renovation">
          <span className="field-label">増改築の有無</span>
          <Segmented
            ariaLabel="増改築の有無"
            options={RENOVATION_OPTIONS}
            value={reno.status ?? undefined}
            // 選択中をもう一度押すと未選択に戻す
            onChange={(v) => setReno({ status: reno.status === v ? null : v })}
          />
        </div>
        {reno.status === 'yes' && (
          <div className="renovation-detail">
            <TextInput label="増改築の場所" value={reno.location} onChange={(v) => setReno({ location: v })} placeholder="例:3階 東側" />
            <NumberInput
              label="増築面積"
              unit="㎡"
              decimal
              optional
              value={reno.area}
              error={errors.renovationArea}
              onChange={(v) => setReno({ area: v })}
            />
            <TextInput label="増改築時期" value={reno.period} onChange={(v) => setReno({ period: v })} placeholder="例:令和5年3月" />
          </div>
        )}
        <div className="field">
          <span className="field-label">増改築の写真</span>
          <PhotoStrip
            title="増改築"
            photoIds={reno.photoIds}
            captions={reno.photoCaptions}
            readOnly={false}
            pending={photos.pending(renovationKey)}
            onAdd={(files) =>
              photos.add(renovationKey, files, (b, id) => ({ ...b, renovation: { ...b.renovation, photoIds: [...b.renovation.photoIds, id] } }))
            }
            onRemove={(id) => photos.remove([id], (b) => ({ ...b, renovation: withoutPhoto(b.renovation, id) }))}
            onCaption={(id, caption) => set('renovation', withCaption(reno, id, caption))}
          />
        </div>
      </Section>

      <section className="section">
        <div className={`section-body opening-section${scaleError ? ' has-error' : ''}`}>
          <button type="button" className="opening-toggle" aria-expanded={scaleShown} onClick={() => setScaleOpen(!scaleShown)}>
            <span className="opening-toggle-text">
              <span>{`${title}の規模`}</span>
              <small>{scaleSummary}</small>
            </span>
            <span className="opening-toggle-mark" aria-hidden="true">
              {scaleShown ? '▾' : '▸'}
            </span>
          </button>
          {scaleShown && (
            <div className="opening-body">
              {areas.total === null ? (
                <NumberInput label="延べ面積" unit="㎡" decimal value={form.totalFloorArea} error={errors.totalFloorArea} onChange={(v) => set('totalFloorArea', v)} />
              ) : (
                // 各階の床面積を入力した場合は、その合計(直接は入力しない)
                <div className="field">
                  <span className="field-label">延べ面積</span>
                  <p className="computed-value">
                    <strong>{areas.total.toLocaleString('ja-JP')}</strong> ㎡<small>(各階の床面積の合計)</small>
                  </p>
                </div>
              )}
              <div className="field-row">
                <NumberInput label="地上階数" unit="階" value={form.floorsAbove} error={errors.floorsAbove} onChange={(v) => set('floorsAbove', v)} />
                <NumberInput label="地下階数" unit="階" value={form.floorsBelow} error={errors.floorsBelow} onChange={(v) => set('floorsBelow', v)} />
              </div>
              <NumberInput
                label="最高高さ"
                unit="m"
                decimal
                optional
                hint="台帳の棟別「最高高さ」に書きます(未入力でも保存できます)"
                value={form.height}
                error={errors.height}
                onChange={(height) => {
                  // 31mを超える高さを入力したら「高層建築物」を自動でオン(オフは手動のみ。利用者の指示:2026年12月12日)
                  const h = parseNumber(height);
                  onChange({ ...form, height, isHighRise: form.isHighRise || (h !== null && h > 31) });
                }}
              />
              <FloorAreaInput
                floors={floors}
                values={form.floorAreas}
                uses={form.floorUses}
                errors={errors}
                total={areas.total}
                onChange={(v) => set('floorAreas', v)}
                onUsesChange={(v) => set('floorUses', v)}
              />
              {composite ? (
                <TenantsInput
                  tenants={form.tenants}
                  floors={floors}
                  errors={errors}
                  summary={summary}
                  fallback={form.capacityFallback}
                  onChange={(v) => set('tenants', v)}
                />
              ) : (
                <FloorCapacityInput
                  floors={floors}
                  staff={form.floorStaff}
                  other={form.floorOther}
                  legacy={form.floorCapacities}
                  errors={errors}
                  summary={summary}
                  fallback={form.capacityFallback}
                  onChange={(v) => onChange({ ...form, floorStaff: v.staff, floorOther: v.other })}
                />
              )}
            </div>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-body">
          <OpeningRecordsInput
            buildingId={form.id}
            floorAreas={form.floorAreas}
            photos={photos}
            records={form.openingRecords}
            floors={floors.filter((f) => !f.startsWith('B'))}
            errors={errors}
            onChange={setOpeningRecords}
          />
        </div>
      </section>

      <Section title="構造・管理">
        <Field label="構造(主要構造部・内装)" hint="屋内消火栓設備の基準面積の緩和(令第11条第2項)に使います。3倍:主要構造部が耐火構造で、壁・天井の仕上げが難燃材料。2倍:耐火構造(その他)、又は準耐火構造で仕上げが難燃材料">
          {(id) => (
            <select
              id={id}
              value={form.structure ?? ''}
              onChange={(e) => {
                const v = e.target.value as BuildingStructure | '';
                const { structure: _s, ...rest } = form;
                void _s;
                onChange(v ? { ...rest, structure: v } : rest);
              }}
            >
              <option value="">未選択(緩和なし)</option>
              {STRUCTURE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Toggle label="高層建築物" description="高さ31m超" checked={form.isHighRise} onChange={(v) => set('isHighRise', v)} />
        <Toggle
          label="無窓階あり"
          description={windowless.length ? `有効開口部の記録で無窓階:${windowless.map(floorLabel).join('・')}` : undefined}
          checked={form.hasWindowlessFloor}
          onChange={(v) => set('hasWindowlessFloor', v)}
        />
        <Toggle label="特定一階段等防火対象物" description="地階・3階以上に特定用途があり屋内階段が1つ" checked={form.isSingleStaircase} onChange={(v) => set('isSingleStaircase', v)} />
        <Toggle label="管理権原が複数" description="テナントごとに権原が分かれている" checked={form.hasMultipleOwners} onChange={(v) => set('hasMultipleOwners', v)} />
      </Section>

      <Section title="設置済みの消防用設備等">
        <ChipGroup ariaLabel="消防用設備等" options={EQUIPMENT_OPTIONS} selected={form.installedEquipment} onChange={(v) => set('installedEquipment', v)} />
      </Section>

      <Section title="火気使用設備・危険物等">
        <ChipGroup ariaLabel="火気使用設備・危険物等" options={FACILITY_OPTIONS} selected={form.facilities} onChange={(v) => set('facilities', v)} />
      </Section>

      {showNotifications && (
      <Section title="各種届出の状況">
        <ul className="notification-list">
          {NOTIFICATION_OPTIONS.map((n) => (
            <li key={n.value}>
              <span className="notification-label">{n.label}</span>
              <Segmented
                ariaLabel={n.label}
                options={NOTIFICATION_STATUS_OPTIONS}
                value={form.notifications[n.value]}
                onChange={(v) => set('notifications', { ...form.notifications, [n.value]: v })}
              />
            </li>
          ))}
        </ul>
      </Section>
      )}
    </form>
  );
}
