import { useEffect, useMemo, useState } from 'react';
import { BuildingForm } from '../components/BuildingForm';
import { Field, NumberInput, PersonInput, Section, TextInput } from '../components/controls';
import { Header, HeaderLink } from '../components/Header';
import { InspectorsInput } from '../components/InspectorsInput';
import {
  emptyBuildingForm,
  emptySiteForm,
  emptySiteNumber,
  toBuildingForm,
  toSiteForm,
  validateBuildingForm,
  validateSiteForm,
  type BuildingFormState,
  type SiteFormState,
} from '../logic/buildingForm';
import { extractChecklistItems } from '../logic/extractChecklist';
import {
  createCase,
  newId,
  normalizeInspectors,
  parseInspectors,
  buildingInfoPhotoIds,
  removedBuildingsWithInput,
  today,
  updateCaseInfo,
} from '../logic/inspectionCase';
import { processImage } from '../photos/processImage';
import { navigate, paths } from '../router';
import { deleteCase, deletePhoto, deletePhotosByCase, getCase, saveCase, savePhoto } from '../storage/caseStore';
import { loadInspectors, loadOffice, storeInspectors, storeOffice } from '../storage/formDefaults';
import { splitLegacyBuilding, type LegacyBuilding } from '../storage/migrate';
import type { InspectionCase, Inspector, OfficeInfo } from '../types/inspection';
import { storageKey } from '../channel';
import { CaseTabs } from '../components/CaseTabs';
import { SiteNumberInput } from '../components/SiteNumberInput';
import { FIRE_ZONES, usageCodeFor, ZONINGS } from '../data/siteCodes';

interface MetaForm {
  inspectionDate: string;
  inspectors: Inspector[];
  office: OfficeInfo;
}

interface Draft {
  /** 案件ID。新規でも下書きの段階で決め、写真をこのIDで保存する */
  caseId: string;
  site: SiteFormState;
  buildings: BuildingFormState[];
  meta: MetaForm;
}

/**
 * 新規入力中の下書きを端末内に退避する(Safariのタブ破棄・再読込対策)。
 * 案件として作成した時点で破棄する。
 */
const DRAFT_KEY = 'newCaseDraft:v2';
/** 1棟のみだった頃の下書き */
const LEGACY_DRAFT_KEY = 'newCaseDraft:v1';

function emptyDraft(): Draft {
  return {
    caseId: newId(),
    site: emptySiteForm(),
    buildings: [emptyBuildingForm()],
    // 所属・TEL・検査員は前回の値を自動で入れる
    meta: { inspectionDate: today(), inspectors: loadInspectors(), office: loadOffice() },
  };
}

const LEGACY_BUILDING_FIELDS = [
  'usage',
  'totalFloorArea',
  'floorsAbove',
  'floorsBelow',
  'isHighRise',
  'hasWindowlessFloor',
  'isSingleStaircase',
  'hasMultipleOwners',
  'installedEquipment',
  'facilities',
  'notifications',
];

/** 旧形式(v1:1棟のみ)の下書きを変換する */
function fromLegacyDraft(raw: string): Draft {
  const e = emptyDraft();
  const d = JSON.parse(raw) as {
    caseId?: string;
    form?: Partial<LegacyBuilding> & { capacity?: string; ownerName?: string; renovation?: BuildingFormState['renovation'] };
    meta?: { inspectionDate?: string; inspectors?: Inspector[] | string; witness?: string };
  };
  const f = d.form ?? {};
  const blank = emptyBuildingForm();
  const site: SiteFormState = {
    name: f.name ?? '',
    address: f.address ?? '',
    siteArea: '',
    phone: '',
    emergencyPhone: '',
    emergencyName: '',
    siteNumber: emptySiteNumber(),
    zoning: '',
    fireZone: '',
    representative: f.representative ?? (f.ownerName ? { title: '', name: f.ownerName } : { title: '', name: '' }),
    witness: f.witness ?? (d.meta?.witness ? { title: '', name: d.meta.witness } : { title: '', name: '' }),
  };
  // 16項の「含まれる用途」はテナントとして引き継ぐ
  const legacy = f.usage
    ? splitLegacyBuilding({ ...(f as LegacyBuilding), subUsages: f.subUsages ?? [] }, blank.id).building
    : null;
  const capacity = Number(f.capacity);
  const building: BuildingFormState = {
    ...blank,
    ...Object.fromEntries(Object.entries(f).filter(([k]) => LEGACY_BUILDING_FIELDS.includes(k))),
    renovation: { ...blank.renovation, ...f.renovation },
    tenants: (legacy?.tenants ?? []).map((t) => ({ ...t, area: '', capacity: '', staff: '', other: '' })),
    capacityFallback: f.capacity && Number.isInteger(capacity) ? capacity : null,
  };
  const saved = d.meta?.inspectors;
  const inspectors =
    typeof saved === 'string'
      ? parseInspectors(saved).map((name) => ({ rank: '', name }))
      : Array.isArray(saved) && saved.length
        ? saved
        : e.meta.inspectors;
  return {
    caseId: d.caseId ?? e.caseId,
    site,
    buildings: [building],
    meta: { inspectionDate: d.meta?.inspectionDate ?? e.meta.inspectionDate, inspectors, office: e.meta.office },
  };
}

/** 下書きの棟を現在の形式に(有効開口部の方角・写真が無かった頃の下書きは空欄に) */
function fromDraftBuilding(b: BuildingFormState): BuildingFormState {
  const f = { ...emptyBuildingForm(b.id), ...b };
  return {
    ...f,
    // 収容人員の内訳(従業者等・その他)が無い以前の下書きは空欄で補う
    tenants: f.tenants.map((t) => ({ ...t, staff: t.staff ?? '', other: t.other ?? '' })),
    openingRecords: f.openingRecords.map((r) => ({
      ...r,
      photoIds: r.photoIds ?? [],
      photoCaptions: r.photoCaptions ?? {},
      openings: r.openings.map((o) => ({ ...o, direction: o.direction ?? '', sillHeight: o.sillHeight ?? '', photoIds: o.photoIds ?? [], photoCaptions: o.photoCaptions ?? {} })),
    })),
  };
}

/** 保存した下書きを現在の形式に(後から増えた入力欄は空欄で補う) */
function parseDraft(d: Partial<Draft>): Draft {
  const e = emptyDraft();
  return {
    caseId: d.caseId ?? e.caseId,
    site: { ...e.site, ...d.site },
    buildings: d.buildings?.length ? d.buildings.map(fromDraftBuilding) : e.buildings,
    meta: { ...e.meta, ...d.meta },
  };
}

function loadDraft(): Draft {
  try {
    const raw = localStorage.getItem(storageKey(DRAFT_KEY));
    if (raw) return parseDraft(JSON.parse(raw) as Partial<Draft>);
    const legacy = localStorage.getItem(storageKey(LEGACY_DRAFT_KEY));
    if (legacy) return fromLegacyDraft(legacy);
  } catch {
    // 保存領域が使えない環境では空のフォームから開始
  }
  return emptyDraft();
}

function storeDraft(d: Draft | null) {
  try {
    if (d) localStorage.setItem(storageKey(DRAFT_KEY), JSON.stringify(d));
    else localStorage.removeItem(storageKey(DRAFT_KEY));
    localStorage.removeItem(storageKey(LEGACY_DRAFT_KEY));
  } catch {
    // 保存できなくても入力は継続できる
  }
}

/**
 * 編集中の下書き(案件ごと)。「保存」を押さずに画面を離れても入力が消えないよう端末内に退避し、
 * 次に編集画面を開いたときに復元する。保存・「編集前に戻す」・案件の削除で破棄する(利用者の指示:2026年12月15日)
 */
const editDraftKey = (caseId: string) => `editCaseDraft:${caseId}`;

interface EditDraft {
  draft: Draft;
  /** 編集中に外した保存済みの写真(「保存」したときに削除する) */
  removedPhotos: string[];
}

function loadEditDraft(caseId: string): EditDraft | null {
  try {
    const raw = localStorage.getItem(storageKey(editDraftKey(caseId)));
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<EditDraft>;
    if (!d.draft) return null;
    return { draft: parseDraft({ ...d.draft, caseId }), removedPhotos: d.removedPhotos ?? [] };
  } catch {
    return null;
  }
}

function storeEditDraft(caseId: string, d: EditDraft | null) {
  try {
    if (d) localStorage.setItem(storageKey(editDraftKey(caseId)), JSON.stringify(d));
    else localStorage.removeItem(storageKey(editDraftKey(caseId)));
  } catch {
    // 保存できなくても入力は継続できる
  }
}

/** 保存済みの案件を入力フォームの形に */
function fromCase(c: InspectionCase): Draft {
  return {
    caseId: c.id,
    site: toSiteForm(c.site),
    buildings: c.buildings.map(toBuildingForm),
    meta: {
      inspectionDate: c.inspectionDate,
      inspectors: c.inspectors.length ? c.inspectors : [{ rank: '', name: '' }],
      office: c.office ?? loadOffice(),
    },
  };
}

/** 下書きに含まれる写真ID(増改築・有効開口部) */
function collectPhotoIds(d: Draft): string[] {
  return d.buildings.flatMap(buildingInfoPhotoIds);
}

/** 表示用の棟名 */
const tabName = (b: BuildingFormState, i: number) => b.label.trim() || `第${i + 1}棟`;

export function CaseFormScreen({ caseId }: { caseId?: string }) {
  const isEdit = caseId !== undefined;
  const [existing, setExisting] = useState<InspectionCase | null>(null);
  const [draft, setDraft] = useState<Draft | null>(() => (isEdit ? null : loadDraft()));
  const [active, setActive] = useState(0);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notFound, setNotFound] = useState(false);
  /** 処理中の写真の枚数(写真の保存キーごと) */
  const [pendingPhotos, setPendingPhotos] = useState<Record<string, number>>({});
  /** 編集中に外した保存済みの写真(「保存」したときに削除する) */
  const [removedPhotos, setRemovedPhotos] = useState<string[]>([]);
  /** 編集前の内容(JSON)。これと違うときだけ編集中の下書きを残す */
  const [original, setOriginal] = useState<string | null>(null);
  /** 保存していない編集内容を復元したか */
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    if (!isEdit) return;
    void getCase(caseId).then((c) => {
      if (!c) return setNotFound(true);
      setExisting(c);
      const base = fromCase(c);
      setOriginal(JSON.stringify(base));
      const saved = loadEditDraft(c.id);
      // 有効開口部は現場チェックで入力するので、下書きではなく案件の記録を使う(試験版)
      if (saved) saved.draft = withCaseOpenings(saved.draft, base);
      if (saved && JSON.stringify(saved.draft) !== JSON.stringify(base)) {
        setDraft(saved.draft);
        setRemovedPhotos(saved.removedPhotos);
        setRestored(true);
      } else {
        setDraft(base);
      }
    });
  }, [caseId, isEdit]);

  useEffect(() => {
    if (!draft) return;
    if (!isEdit) return storeDraft(draft);
    // 編集画面:編集前から変わっていれば下書きとして残す(戻っても消えない)
    if (original === null) return;
    const changed = JSON.stringify(draft) !== original || removedPhotos.length > 0;
    storeEditDraft(draft.caseId, changed ? { draft, removedPhotos } : null);
  }, [draft, isEdit, original, removedPhotos]);

  const validation = useMemo(() => {
    if (!draft) return null;
    const suggested = usageCodeFor(draft.buildings[0]?.usage);
    return { site: validateSiteForm(draft.site, suggested), buildings: draft.buildings.map(validateBuildingForm) };
  }, [draft]);
  const itemCount = useMemo(
    () =>
      (validation?.buildings ?? []).reduce(
        (n, v) => n + (v.building ? extractChecklistItems(v.building, undefined, validation?.site.site ?? {}).length : 0),
        0,
      ),
    [validation],
  );

  if (notFound) {
    return (
      <>
        <Header title="案件" left={<HeaderLink href={paths.list()}>‹ 一覧</HeaderLink>} />
        <main className="app-main"><p className="error-banner">案件が見つかりません。</p></main>
      </>
    );
  }
  if (!draft || !validation) return null;

  const current = Math.min(active, draft.buildings.length - 1);
  const allValid = !!validation.site.site && validation.buildings.every((v) => v.building);
  const dateError = showErrors && !draft.meta.inspectionDate ? '検査日を入力してください' : undefined;
  const setMeta = (patch: Partial<MetaForm>) => setDraft({ ...draft, meta: { ...draft.meta, ...patch } });
  const setSite = (patch: Partial<SiteFormState>) => setDraft({ ...draft, site: { ...draft.site, ...patch } });
  // 写真の処理中に他の入力が変わっても上書きしないよう、常に最新の状態を更新する
  const updateBuildingForm = (id: string, fn: (b: BuildingFormState) => BuildingFormState) =>
    setDraft((d) => d && { ...d, buildings: d.buildings.map((x) => (x.id === id ? fn(x) : x)) });

  /** 保存済みの案件にある写真は「保存」まで削除しない(「戻る」で取り消せるように) */
  const isSavedPhoto = (id: string) => existing?.buildings.some((x) => buildingInfoPhotoIds(x).includes(id)) ?? false;
  const dropPhotos = (ids: string[]) => {
    setRemovedPhotos((r) => [...r, ...ids.filter(isSavedPhoto)]);
    for (const id of ids.filter((x) => !isSavedPhoto(x))) void deletePhoto(id).catch(() => undefined);
  };
  const countPending = (key: string, n: number) => setPendingPhotos((p) => ({ ...p, [key]: (p[key] ?? 0) + n }));

  /**
   * 対象物情報の入力欄(増改築・有効開口部)に写真を追加する。
   * attach は最新の入力状態に写真IDを足す関数(処理中に他の入力が変わっても上書きしないように)。
   */
  const addPhotos = async (
    buildingId: string,
    key: string,
    files: File[],
    attach: (b: BuildingFormState, photoId: string) => BuildingFormState,
  ) => {
    countPending(key, files.length);
    // 端末のメモリを圧迫しないよう1枚ずつ処理する
    for (const file of files) {
      try {
        const img = await processImage(file);
        const id = newId();
        await savePhoto({ id, caseId: draft.caseId, itemId: key, ...img, createdAt: new Date().toISOString() });
        updateBuildingForm(buildingId, (x) => attach(x, id));
      } catch (e) {
        alert(
          e instanceof DOMException && e.name === 'QuotaExceededError'
            ? '端末の空き容量が不足しているため写真を保存できませんでした。'
            : `写真を追加できませんでした(${e instanceof Error ? e.message : String(e)})`,
        );
      } finally {
        countPending(key, -1);
      }
    }
  };

  const addBuilding = () => {
    setDraft({ ...draft, buildings: [...draft.buildings, emptyBuildingForm()] });
    setActive(draft.buildings.length);
  };

  const removeBuilding = (target: BuildingFormState, index: number) => {
    const name = tabName(target, index);
    // 保存済みの棟で、判定・メモ・写真などの入力があるか
    const hasResults =
      !!existing &&
      removedBuildingsWithInput(existing, existing.buildings.filter((x) => x.id !== target.id)).some((x) => x.id === target.id);
    const msg = hasResults
      ? `「${name}」を削除しますか?\nこの棟の判定・メモ・写真も削除されます(「保存」した時点で確定します)。`
      : `「${name}」を削除しますか?`;
    if (!confirm(msg)) return;
    dropPhotos(buildingInfoPhotoIds(target));
    setDraft({ ...draft, buildings: draft.buildings.filter((x) => x.id !== target.id) });
    setActive(Math.max(0, index - 1));
  };

  const submit = async () => {
    if (!allValid || !draft.meta.inspectionDate) {
      setShowErrors(true);
      // 入力に不備のある最初の棟を開く
      const bad = validation.buildings.findIndex((v) => !v.building);
      if (validation.site.site && bad >= 0) setActive(bad);
      requestAnimationFrame(() =>
        document.querySelector('.has-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
      );
      return;
    }
    const site = validation.site.site!;
    const buildings = validation.buildings.map((v) => v.building!);
    const office = { department: draft.meta.office.department.trim(), phone: draft.meta.office.phone.trim() };
    const meta = { inspectionDate: draft.meta.inspectionDate, inspectors: normalizeInspectors(draft.meta.inspectors), office };
    storeOffice(office);
    storeInspectors(meta.inspectors);
    setSaving(true);
    try {
      if (existing) {
        // 有効開口部は現場チェックで入力・保存済み(この画面では変えない。試験版)
        const latest = (await getCase(existing.id)) ?? existing;
        const kept = buildings.map((b) => ({ ...b, openingRecords: latest.buildings.find((x) => x.id === b.id)?.openingRecords ?? [] }));
        const { case: next, removedPhotoIds } = updateCaseInfo(latest, site, kept, meta);
        const before = existing.checklists.reduce((n, cl) => n + cl.itemIds.length, 0);
        const after = next.checklists.reduce((n, cl) => n + cl.itemIds.length, 0);
        if (before !== after && !confirm(`チェック項目が ${before} 件から ${after} 件に変わります。\n入力済みの結果は保持されます。保存しますか?`)) {
          return;
        }
        await saveCase(next);
        storeEditDraft(existing.id, null);
        await Promise.all([...removedPhotos, ...removedPhotoIds].map((id) => deletePhoto(id).catch(() => undefined)));
        navigate(paths.check(existing.id), { replace: true });
      } else {
        const c = createCase(site, buildings, meta, new Date(), draft.caseId);
        await saveCase(c);
        storeDraft(null);
        navigate(paths.check(c.id), { replace: true });
      }
    } catch (e) {
      alert(`保存できませんでした:${String(e)}`);
    } finally {
      setSaving(false);
    }
  };

  const clear = () => {
    if (!confirm('入力内容をすべて消去しますか?')) return;
    // 下書きで追加した写真も削除する
    void deletePhotosByCase(draft.caseId).catch(() => undefined);
    setDraft(emptyDraft());
    setActive(0);
    setShowErrors(false);
  };

  const remove = async () => {
    if (!existing) return;
    if (!confirm(`「${existing.site.name}」を削除しますか?\nこの操作は取り消せません。`)) return;
    await deleteCase(existing.id);
    storeEditDraft(existing.id, null);
    navigate(paths.list(), { replace: true });
  };

  /** 保存していない編集内容を捨てて、保存済みの内容に戻す */
  const revert = () => {
    if (!existing || !confirm('保存していない編集内容を破棄して、保存済みの内容に戻しますか?')) return;
    // 編集中に追加した写真(保存済みの案件に無いもの)は削除する
    const before = new Set(existing.buildings.flatMap(buildingInfoPhotoIds));
    void Promise.all(collectPhotoIds(draft).filter((id) => !before.has(id)).map((id) => deletePhoto(id).catch(() => undefined)));
    storeEditDraft(existing.id, null);
    setDraft(fromCase(existing));
    setRemovedPhotos([]);
    setRestored(false);
    setShowErrors(false);
  };

  const siteErrors = showErrors ? validation.site.errors : {};
  const b = draft.buildings[current];
  const multi = draft.buildings.length > 1;

  return (
    <>
      <Header
        title={isEdit ? '対象物情報の編集' : '新規案件'}
        left={<HeaderLink href={isEdit ? paths.check(caseId) : paths.list()}>{isEdit ? '‹ 戻る' : '‹ 一覧'}</HeaderLink>}
        right={
          !isEdit && (
            <button type="button" className="header-btn" onClick={clear}>
              クリア
            </button>
          )
        }
      >
        {/* 保存を押さずにほかの画面へ移っても、入力途中は案件ごとの下書きとして残る */}
        {isEdit && caseId && <CaseTabs caseId={caseId} active="edit" />}
      </Header>
      <main className="app-main">
        {isEdit && restored && (
          <div className="draft-notice" role="status">
            <span>保存していない編集内容を復元しました。「保存」を押すと案件に反映されます。</span>
            <button type="button" className="draft-revert" onClick={revert}>
              編集前に戻す
            </button>
          </div>
        )}
        <Section title="検査情報">
          <Field label="検査日" required error={dateError}>
            {(id) => (
              <input id={id} type="date" value={draft.meta.inspectionDate} onChange={(e) => setMeta({ inspectionDate: e.target.value })} />
            )}
          </Field>
          <InspectorsInput
            value={draft.meta.inspectors}
            onChange={(inspectors) => setMeta({ inspectors })}
            hint="次の案件にも自動で入ります(変更・削除できます)"
          />
          <TextInput
            label="所属"
            value={draft.meta.office.department}
            onChange={(department) => setMeta({ office: { ...draft.meta.office, department } })}
            placeholder="例:高知市中央消防署庶務予防係"
            hint="査察結果通知書に記載します。次の案件にも自動で入ります"
          />
          <TextInput
            label="問い合わせ先TEL"
            inputMode="tel"
            value={draft.meta.office.phone}
            onChange={(phone) => setMeta({ office: { ...draft.meta.office, phone } })}
            placeholder="例:088-000-0000"
          />
          {/* 立会者(敷地情報の立会者として保存。基本情報には重複するので置かない:利用者の指示 2026年12月12日) */}
          <PersonInput
            label="立会者"
            titlePlaceholder="例:防火管理者"
            value={draft.site.witness}
            onChange={(witness) => setSite({ witness })}
            highlightEmpty
          />
        </Section>

        <Section title="基本情報">
          <TextInput label="名称" required value={draft.site.name} error={siteErrors.name} onChange={(v) => setSite({ name: v })} placeholder="例:○○ビル" />
          <TextInput label="所在地" value={draft.site.address} onChange={(v) => setSite({ address: v })} placeholder="例:高知市本町○丁目" />
          <NumberInput
            label="敷地面積"
            unit="㎡"
            decimal
            optional
            value={draft.site.siteArea}
            error={siteErrors.siteArea}
            onChange={(v) => setSite({ siteArea: v })}
          />
          <SiteNumberInput
            value={draft.site.siteNumber}
            suggestedUsage={usageCodeFor(draft.buildings[0]?.usage)}
            onChange={(siteNumber) => setSite({ siteNumber })}
          />
          <Field label="用途地域" hint="台帳表の「用途地域」の欄に記載します">
            {(id) => (
              <select id={id} value={draft.site.zoning} onChange={(e) => setSite({ zoning: e.target.value })}>
                <option value="">未選択</option>
                {draft.site.zoning && !(ZONINGS as readonly string[]).includes(draft.site.zoning) && (
                  <option value={draft.site.zoning}>{draft.site.zoning}</option>
                )}
                {ZONINGS.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <fieldset className="field">
            <legend className="field-label">防火地域</legend>
            <p className="field-hint">台帳表の「防火・準防火・その他」の選んだものを丸で囲みます(もう一度押すと未選択)</p>
            <div className="defect-kinds choice-chips" role="radiogroup" aria-label="防火地域">
              {FIRE_ZONES.map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={draft.site.fireZone === v}
                  className={`kind-chip record${draft.site.fireZone === v ? ' on' : ''}`}
                  onClick={() => setSite({ fireZone: draft.site.fireZone === v ? '' : v })}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
          <PersonInput label="代表者(通知書の名宛人)" titlePlaceholder="例:代表取締役" value={draft.site.representative} onChange={(representative) => setSite({ representative })} highlightEmpty />
          <TextInput
            label="電話番号(相手方)"
            inputMode="tel"
            value={draft.site.phone}
            onChange={(phone) => setSite({ phone })}
            placeholder="例:088-000-0000"
            hint="台帳表の所有者の「TEL」に記載します"
          />
          {/* 緊急連絡先は氏名とTELに分けて入力(利用者の指示:2026年12月12日) */}
          <fieldset className="field person-field">
            <legend className="field-label">緊急連絡先</legend>
            <p className="field-hint person-hint">夜間・休日の連絡先。台帳表の「夜間等連絡氏名・TEL」に記載します</p>
            <div className="person-org">
              <label htmlFor="emergency-name" className="sub-label">氏名</label>
              <input
                id="emergency-name"
                type="text"
                value={draft.site.emergencyName}
                aria-label="緊急連絡先の氏名"
                onChange={(e) => setSite({ emergencyName: e.target.value })}
              />
            </div>
            <div className="person-org">
              <label htmlFor="emergency-phone" className="sub-label">TEL</label>
              <input
                id="emergency-phone"
                type="tel"
                inputMode="tel"
                value={draft.site.emergencyPhone}
                placeholder="例:090-0000-0000"
                aria-label="緊急連絡先のTEL"
                onChange={(e) => setSite({ emergencyPhone: e.target.value })}
              />
            </div>
          </fieldset>
        </Section>

        <h2 className="section-title building-tabs-title">棟{multi && `(${draft.buildings.length}棟)`}</h2>
        <div className="building-tabs" role="tablist" aria-label="棟">
          {draft.buildings.map((x, i) => {
            const invalid = showErrors && !validation.buildings[i].building;
            return (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={i === current}
                className={`chip${i === current ? ' on' : ''}${invalid ? ' invalid' : ''}`}
                onClick={() => setActive(i)}
              >
                {tabName(x, i)}
                {invalid && <span className="tab-alert" aria-label="未入力あり">!</span>}
              </button>
            );
          })}
          <button type="button" className="chip add" onClick={addBuilding}>
            ＋ 棟を追加
          </button>
        </div>

        <BuildingForm
          key={b.id}
          title={multi ? tabName(b, current) : '対象物'}
          showNotifications={current === 0}
          form={b}
          errors={showErrors ? validation.buildings[current].errors : {}}
          onChange={(form) => updateBuildingForm(b.id, () => form)}
          photos={{
            pending: (key) => pendingPhotos[key] ?? 0,
            add: (key, files, attach) => void addPhotos(b.id, key, files, attach),
            remove: (ids, detach) => {
              if (detach) updateBuildingForm(b.id, detach);
              dropPhotos(ids);
            },
          }}
        />

        {multi && (
          <button type="button" className="danger-btn" onClick={() => removeBuilding(b, current)}>
            「{tabName(b, current)}」を削除
          </button>
        )}
        {existing && (
          <button type="button" className="danger-btn" onClick={() => void remove()}>
            この案件を削除
          </button>
        )}
      </main>
      <footer className="action-bar">
        <span className="action-count">
          {allValid ? (
            <>
              該当 <strong>{itemCount}</strong> 件{multi && <small>({draft.buildings.length}棟)</small>}
            </>
          ) : (
            '必須項目を入力'
          )}
        </span>
        <button type="button" className="primary-btn" onClick={() => void submit()} disabled={saving}>
          {isEdit ? '保存' : '抽出して検査開始'}
        </button>
      </footer>
    </>
  );
}

/** 下書きの有効開口部を案件の記録に置き換える(有効開口部は現場チェックで入力する。試験版) */
function withCaseOpenings(d: Draft, base: Draft): Draft {
  return {
    ...d,
    buildings: d.buildings.map((b) => ({ ...b, openingRecords: base.buildings.find((x) => x.id === b.id)?.openingRecords ?? [] })),
  };
}
