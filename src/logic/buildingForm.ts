/**
 * 対象物情報入力フォームの状態と検証。
 *
 * - 敷地(名称・所在地・代表者・立会者)は案件で1つ
 * - 棟ごとに用途・規模・設備等を入力する
 * - 収容人員は階ごとに入力し、合計を算出する。16項はテナントごとに入力し、階ごとに自動で合計する
 *   (従業者等・その他(㎡割)に分けて入力し、その和を収容人員とする。内訳の無い以前のデータは合計のまま使う)
 * - 床面積は階ごと(地階を含む)に入力でき、1階でも入力すると延べ面積はその合計になる(未入力なら延べ面積を直接入力)
 *
 * 数値欄は入力途中の空欄を許すため文字列で保持し、検証時に変換する。
 */
import type {
  BuildingInfo,
  CapacityParts,
  FireZone,
  FloorKey,
  PersonInfo,
  RenovationInfo,
  SiteInfo,
  SiteNumber,
  Tenant,
  UsageCategory,
} from '../types/inspection';
import { isCompositeUsage } from './extractChecklist';
import { floorKeys, floorLabel } from './floors';
import { newId } from './inspectionCase';
import { parseNumber } from './number';
import { toOpeningRecordForms, validateOpeningRecords, type OpeningRecordForm } from './openings';

export { parseNumber };

// ---------------------------------------------------------------------------
// 敷地
// ---------------------------------------------------------------------------

export interface SiteFormState {
  name: string;
  address: string;
  /** 敷地面積(㎡。入力途中を許すため文字列) */
  siteArea: string;
  representative: PersonInfo;
  witness: PersonInfo;
  /** 相手方の電話番号 */
  phone: string;
  /** 緊急連絡先の電話番号 */
  emergencyPhone: string;
  /** 緊急連絡先の氏名 */
  emergencyName: string;
  /** 敷地番号(項が空のときは1棟目の用途から選んだ番号を使う) */
  siteNumber: SiteNumber;
  /** 用途地域(未選択は '') */
  zoning: string;
  /** 防火地域(未選択は '') */
  fireZone: FireZone | '';
}

export const emptySiteNumber = (): SiteNumber => ({ office: '', usage: '', district: '', number: '' });

/** 敷地番号の番号(3桁。数字だけなら足りない桁を0で埋める) */
export function padSiteNumber(n: string): string {
  const t = n.trim().replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  return /^\d{1,2}$/.test(t) ? t.padStart(3, '0') : t;
}

const emptyPerson = (): PersonInfo => ({ org: '', title: '', name: '' });

export function emptySiteForm(): SiteFormState {
  return {
    name: '',
    address: '',
    siteArea: '',
    representative: emptyPerson(),
    witness: emptyPerson(),
    phone: '',
    emergencyPhone: '',
    emergencyName: '',
    siteNumber: emptySiteNumber(),
    zoning: '',
    fireZone: '',
  };
}

export function toSiteForm(s: SiteInfo): SiteFormState {
  return {
    name: s.name,
    address: s.address,
    siteArea: s.siteArea === undefined ? '' : String(s.siteArea),
    representative: { ...emptyPerson(), ...s.representative },
    witness: { ...emptyPerson(), ...s.witness },
    phone: s.phone ?? '',
    emergencyPhone: s.emergencyPhone ?? '',
    emergencyName: s.emergencyName ?? '',
    siteNumber: { ...emptySiteNumber(), ...s.siteNumber },
    zoning: s.zoning ?? '',
    fireZone: s.fireZone ?? '',
  };
}

/** 社名・役職・氏名がすべて空なら未入力として扱う */
export function normalizePerson(p: PersonInfo | undefined): PersonInfo | undefined {
  if (!p) return undefined;
  const org = (p.org ?? '').trim();
  const title = p.title.trim();
  const name = p.name.trim();
  if (!org && !title && !name) return undefined;
  return org ? { org, title, name } : { title, name };
}

/**
 * 敷地の入力を検証して保存用に変換する。
 * suggestedUsage:敷地番号の項が未選択のときに使う番号(1棟目の用途から選んだもの)
 */
export function validateSiteForm(
  form: SiteFormState,
  suggestedUsage = '',
): { site: SiteInfo | null; errors: { name?: string; siteArea?: string } } {
  const errors: { name?: string; siteArea?: string } = {};
  if (!form.name.trim()) errors.name = '名称を入力してください';
  const areaText = (form.siteArea ?? '').trim();
  const siteArea = areaText ? parseNumber(areaText) : undefined;
  if (siteArea === null || (siteArea !== undefined && siteArea < 0)) errors.siteArea = '敷地面積を数値で入力してください';
  if (errors.name || errors.siteArea) return { site: null, errors };
  return {
    site: {
      name: form.name.trim(),
      address: form.address.trim(),
      ...(siteArea !== undefined && siteArea !== null ? { siteArea } : {}),
      representative: normalizePerson(form.representative),
      witness: normalizePerson(form.witness),
      ...((form.phone ?? '').trim() ? { phone: form.phone.trim() } : {}),
      ...((form.emergencyPhone ?? '').trim() ? { emergencyPhone: form.emergencyPhone.trim() } : {}),
      ...((form.emergencyName ?? '').trim() ? { emergencyName: form.emergencyName.trim() } : {}),
      ...siteNumberOf(form.siteNumber, suggestedUsage),
      ...(form.zoning ? { zoning: form.zoning } : {}),
      ...(form.fireZone ? { fireZone: form.fireZone } : {}),
    },
    errors: {},
  };
}

function siteNumberOf(n: SiteNumber | undefined, suggestedUsage: string): { siteNumber?: SiteNumber } {
  const v = {
    office: (n?.office ?? '').trim(),
    usage: (n?.usage ?? '').trim() || suggestedUsage,
    district: (n?.district ?? '').trim(),
    number: padSiteNumber(n?.number ?? ''),
  };
  return v.office || v.usage || v.district || v.number ? { siteNumber: v } : {};
}

// ---------------------------------------------------------------------------
// 棟
// ---------------------------------------------------------------------------

/** 増改築の入力状態(面積は入力途中を許すため文字列) */
export type RenovationForm = Omit<RenovationInfo, 'area'> & { area: string };

/** テナントの入力状態 */
export type TenantForm = Omit<Tenant, 'area' | 'capacity' | 'staff' | 'other'> & {
  area: string;
  /** 内訳の無い以前のデータの収容人員(内訳を入力するとそちらを使う) */
  capacity: string;
  /** 従業者等 */
  staff: string;
  /** その他(㎡割) */
  other: string;
};

export const SCALE_FIELDS = ['totalFloorArea', 'floorsAbove', 'floorsBelow'] as const;
export type ScaleField = (typeof SCALE_FIELDS)[number];

export type BuildingFormState = Omit<
  BuildingInfo,
  ScaleField | 'usage' | 'renovation' | 'tenants' | 'capacity' | 'floorCapacities' | 'openingRecords' | 'floorAreas' | 'floorUses' | 'height'
> & {
  usage: UsageCategory | '';
  renovation: RenovationForm;
  tenants: TenantForm[];
  /** 階ごとの収容人員(16項以外)。内訳(floorStaff・floorOther)の無い以前のデータの合計 */
  floorCapacities: Record<FloorKey, string>;
  /** 階ごとの収容人員の内訳:従業者等(16項以外) */
  floorStaff: Record<FloorKey, string>;
  /** 階ごとの収容人員の内訳:その他(㎡割)(16項以外) */
  floorOther: Record<FloorKey, string>;
  /** 各階の床面積(㎡、地階を含む。任意) */
  floorAreas: Record<FloorKey, string>;
  /** 各階の用途(任意・自由記入) */
  floorUses: Record<FloorKey, string>;
  /** 最高高さ(m。任意。入力途中を許すため文字列) */
  height: string;
  /** 有効開口部の記録(階ごと) */
  openingRecords: OpeningRecordForm[];
  /**
   * 階ごとの入力が無かった頃の収容人員の合計(移行データ)。
   * 階ごと(テナントごと)の収容人員が1つも入力されていない間はこの値を使う。
   */
  capacityFallback: number | null;
} & Record<ScaleField, string>;

/**
 * エラーのキー:各欄名、`floor:<階>`、`tenant:<テナントID>:<usage|floor|area|capacity>`、
 * `tenants`(テナント全体)、`capacity`(収容人員全体)、`renovationArea`、
 * 有効開口部は `openingRecord:…`・`opening:…`(openings.ts)
 */
export type FormErrors = Partial<Record<string, string>>;

export function emptyRenovation(): RenovationForm {
  return { status: null, location: '', area: '', period: '', photoIds: [], photoCaptions: {} };
}

export function emptyTenant(): TenantForm {
  return { id: newId(), name: '', usage: '', floor: '', area: '', capacity: '', staff: '', other: '' };
}

export function emptyBuildingForm(id = newId()): BuildingFormState {
  return {
    id,
    label: '',
    usage: '',
    renovation: emptyRenovation(),
    subUsages: [],
    tenants: [],
    totalFloorArea: '',
    floorsAbove: '',
    floorsBelow: '0',
    floorCapacities: {},
    floorStaff: {},
    floorOther: {},
    floorAreas: {},
    floorUses: {},
    height: '',
    capacityFallback: null,
    isHighRise: false,
    hasWindowlessFloor: false,
    openingRecords: [],
    isSingleStaircase: false,
    hasMultipleOwners: false,
    installedEquipment: [],
    facilities: [],
    notifications: {},
  };
}

const str = (n: number | undefined) => (n === undefined ? '' : String(n));

function partsOf(parts: Record<FloorKey, CapacityParts> | undefined, key: keyof CapacityParts): Record<FloorKey, string> {
  return Object.fromEntries(
    Object.entries(parts ?? {})
      .filter(([, p]) => p[key] !== undefined)
      .map(([f, p]) => [f, String(p[key])]),
  );
}

export function toBuildingForm(b: BuildingInfo): BuildingFormState {
  const entered = Object.keys(b.floorCapacities).length > 0 || b.tenants.some((t) => t.capacity !== undefined);
  return {
    ...b,
    renovation: b.renovation ? { ...b.renovation, area: str(b.renovation.area) } : emptyRenovation(),
    tenants: b.tenants.map((t) => {
      const hasParts = t.staff !== undefined || t.other !== undefined;
      return {
        ...t,
        area: str(t.area),
        capacity: hasParts ? '' : str(t.capacity),
        staff: str(t.staff),
        other: str(t.other),
      };
    }),
    // 内訳のある階は内訳を、無い階(以前のデータ)は合計を入れる
    floorCapacities: isCompositeUsage(b.usage)
      ? {}
      : Object.fromEntries(
          Object.entries(b.floorCapacities)
            .filter(([k]) => !b.floorCapacityParts?.[k])
            .map(([k, v]) => [k, String(v)]),
        ),
    floorStaff: isCompositeUsage(b.usage) ? {} : partsOf(b.floorCapacityParts, 'staff'),
    floorOther: isCompositeUsage(b.usage) ? {} : partsOf(b.floorCapacityParts, 'other'),
    // 収容人員が未入力(0人)の棟は「以前は合計のみ」の案内を出さない
    capacityFallback: entered || !(b.capacity > 0) ? null : b.capacity,
    floorAreas: Object.fromEntries(Object.entries(b.floorAreas ?? {}).map(([k, v]) => [k, String(v)])),
    floorUses: { ...(b.floorUses ?? {}) },
    height: str(b.height),
    openingRecords: toOpeningRecordForms(b.openingRecords ?? []),
    totalFloorArea: String(b.totalFloorArea),
    floorsAbove: String(b.floorsAbove),
    floorsBelow: String(b.floorsBelow),
  };
}

const SCALE_RULES: Record<ScaleField, { label: string; integer: boolean; min: number }> = {
  totalFloorArea: { label: '延べ面積', integer: false, min: 0 },
  floorsAbove: { label: '地上階数', integer: true, min: 1 },
  floorsBelow: { label: '地下階数', integer: true, min: 0 },
};

/** 人数として読めるか(空欄は null、不正は undefined) */
function parseCount(raw: string): number | null | undefined {
  if (!raw.trim()) return null;
  const v = parseNumber(raw);
  return v === null || !Number.isInteger(v) ? undefined : v;
}

/** 現在の階数入力から階の一覧を求める(階数が未入力・不正なら空) */
export function formFloorKeys(form: Pick<BuildingFormState, 'floorsAbove' | 'floorsBelow'>): FloorKey[] {
  const above = parseNumber(form.floorsAbove);
  const below = parseNumber(form.floorsBelow) ?? 0;
  if (above === null || !Number.isInteger(above) || above < 1 || !Number.isInteger(below)) return [];
  return floorKeys({ floorsAbove: above, floorsBelow: below });
}

export interface FloorAreaSummary {
  /** 階ごとの床面積(入力のあった階のみ) */
  byFloor: Record<FloorKey, number>;
  /** 各階の合計(1階も入力が無ければ null) */
  total: number | null;
}

/** 各階の床面積を集計する(現在の階構成に含まれる階のみ。数値として読めない入力は除く) */
export function summarizeFloorArea(form: Pick<BuildingFormState, 'floorsAbove' | 'floorsBelow' | 'floorAreas'>): FloorAreaSummary {
  const byFloor: Record<FloorKey, number> = {};
  let sum = 0;
  for (const f of formFloorKeys(form)) {
    const raw = (form.floorAreas[f] ?? '').trim();
    if (!raw) continue;
    const v = parseNumber(raw);
    if (v === null) continue;
    byFloor[f] = v;
    sum += v;
  }
  // 小数の誤差を丸める(0.1 + 0.2 等)
  return { byFloor, total: Object.keys(byFloor).length ? Math.round(sum * 100) / 100 : null };
}

/** 収容人員の1件分(階またはテナント)の読み取り結果 */
export interface CapacityReading {
  /** 人数(内訳の和、内訳が無ければ以前のデータの合計。未入力は null) */
  total: number | null;
  /** 内訳(内訳を入力した場合のみ) */
  parts: CapacityParts | null;
  /** 整数として読めない入力がある */
  invalid: boolean;
}

/** 従業者等・その他(㎡割)の入力から人数を求める。どちらも空欄なら以前のデータの合計(legacy)を使う */
export function readCapacity(staff: string, other: string, legacy = ''): CapacityReading {
  const s = parseCount(staff);
  const o = parseCount(other);
  if (s === undefined || o === undefined) return { total: null, parts: null, invalid: true };
  if (s !== null || o !== null) {
    return {
      total: (s ?? 0) + (o ?? 0),
      parts: { ...(s !== null ? { staff: s } : {}), ...(o !== null ? { other: o } : {}) },
      invalid: false,
    };
  }
  const l = parseCount(legacy);
  return { total: typeof l === 'number' ? l : null, parts: null, invalid: l === undefined };
}

const addParts = (a: CapacityParts | undefined, b: CapacityParts): CapacityParts => ({
  ...(a?.staff !== undefined || b.staff !== undefined ? { staff: (a?.staff ?? 0) + (b.staff ?? 0) } : {}),
  ...(a?.other !== undefined || b.other !== undefined ? { other: (a?.other ?? 0) + (b.other ?? 0) } : {}),
});

export interface CapacitySummary {
  /** 階ごとの人数(入力のあった階のみ) */
  byFloor: Record<FloorKey, number>;
  /** 階ごとの内訳(その階の入力がすべて内訳つきの階のみ) */
  partsByFloor: Record<FloorKey, CapacityParts>;
  /** 合計(何も入力が無い場合は移行データの合計、それも無ければ null) */
  total: number | null;
  /** 階が未設定のテナントの人数 */
  unassigned: number;
}

/**
 * 収容人員を集計する(画面の合計表示と検証で共用)。
 * 16項はテナントの収容人員を階ごとに合計する。
 */
export function summarizeCapacity(form: BuildingFormState): CapacitySummary {
  const byFloor: Record<FloorKey, number> = {};
  const partsByFloor: Record<FloorKey, CapacityParts> = {};
  /** 内訳の無い入力があった階(その階の内訳は出さない) */
  const noParts = new Set<FloorKey>();
  let sum = 0;
  let entered = false;
  let unassigned = 0;
  const add = (f: FloorKey | '', r: CapacityReading) => {
    if (r.total === null) return;
    entered = true;
    sum += r.total;
    if (!f) {
      unassigned += r.total;
      return;
    }
    byFloor[f] = (byFloor[f] ?? 0) + r.total;
    if (r.parts) partsByFloor[f] = addParts(partsByFloor[f], r.parts);
    else noParts.add(f);
  };
  if (form.usage && isCompositeUsage(form.usage)) {
    for (const t of form.tenants) add(t.floor, readCapacity(t.staff ?? '', t.other ?? '', t.capacity));
  } else {
    for (const f of formFloorKeys(form)) {
      add(f, readCapacity(form.floorStaff?.[f] ?? '', form.floorOther?.[f] ?? '', form.floorCapacities[f] ?? ''));
    }
  }
  for (const f of noParts) delete partsByFloor[f];
  return { byFloor, partsByFloor, total: entered ? sum : form.capacityFallback, unassigned };
}

function tenantHasInput(t: TenantForm): boolean {
  return !!(t.name.trim() || t.usage || t.floor || t.area.trim() || t.capacity.trim() || t.staff?.trim() || t.other?.trim());
}

export function validateBuildingForm(form: BuildingFormState): {
  building: BuildingInfo | null;
  errors: FormErrors;
} {
  const errors: FormErrors = {};
  if (!form.usage) errors.usage = '用途を選択してください';
  // 各階の床面積を1階でも入力した場合、延べ面積はその合計
  const areas = summarizeFloorArea(form);
  const composite = !!form.usage && isCompositeUsage(form.usage);

  const nums = {} as Record<ScaleField, number>;
  for (const field of SCALE_FIELDS) {
    const rule = SCALE_RULES[field];
    const v = field === 'totalFloorArea' && areas.total !== null ? areas.total : parseNumber(form[field]);
    if (v === null) errors[field] = `${rule.label}を数値で入力してください`;
    else if (rule.integer && !Number.isInteger(v)) errors[field] = `${rule.label}は整数で入力してください`;
    else if (v < rule.min) errors[field] = `${rule.label}は${rule.min}以上で入力してください`;
    else nums[field] = v;
  }
  const floors = formFloorKeys(form);

  // 収容人員・テナント
  const tenants: Tenant[] = [];
  if (composite) {
    for (const t of form.tenants.filter(tenantHasInput)) {
      if (!t.usage) errors[`tenant:${t.id}:usage`] = '用途を選択してください';
      if (t.floor && floors.length && !floors.includes(t.floor)) errors[`tenant:${t.id}:floor`] = '階を選び直してください';
      const area = t.area.trim() ? parseNumber(t.area) : undefined;
      if (area === null) errors[`tenant:${t.id}:area`] = '床面積を数値で入力してください';
      const cap = readCapacity(t.staff ?? '', t.other ?? '', t.capacity);
      if (cap.invalid) errors[`tenant:${t.id}:capacity`] = '収容人員(従業者等・その他)を整数で入力してください';
      tenants.push({
        id: t.id,
        name: t.name.trim(),
        usage: t.usage,
        floor: t.floor,
        ...(typeof area === 'number' ? { area } : {}),
        ...(cap.total !== null ? { capacity: cap.total } : {}),
        ...(cap.parts ?? {}),
      });
    }
    if (!tenants.some((t) => t.usage)) errors.tenants = 'テナントを1件以上入力し、用途を選択してください';
  }
  for (const f of floors) {
    const raw = (form.floorAreas[f] ?? '').trim();
    if (raw && parseNumber(raw) === null) errors[`floorArea:${f}`] = `${floorLabel(f)}の床面積を数値で入力してください`;
  }
  if (!composite) {
    for (const f of floors) {
      if (readCapacity(form.floorStaff?.[f] ?? '', form.floorOther?.[f] ?? '', form.floorCapacities[f] ?? '').invalid) {
        errors[`floor:${f}`] = `${floorLabel(f)}の収容人員(従業者等・その他)を整数で入力してください`;
      }
    }
  }
  // 収容人員は現場で聞き取って入力するため任意(未入力は画面で警告し、0人として保存する。利用者の指示:2026年12月12日)
  const summary = summarizeCapacity(form);

  const r = form.renovation;
  let renovationArea: number | undefined;
  if (r.status === 'yes' && r.area.trim()) {
    const v = parseNumber(r.area);
    if (v === null) errors.renovationArea = '増築面積を数値で入力してください';
    else renovationArea = v;
  }

  // 有効開口部(地上階のみ)
  const openings = validateOpeningRecords(
    form.openingRecords,
    floors.filter((f) => !f.startsWith('B')),
  );
  Object.assign(errors, openings.errors);

  // 最高高さ:任意(未入力はエラーにしない。数値でない入力のみエラー)
  const heightText = (form.height ?? '').trim();
  const height = heightText ? parseNumber(heightText) : undefined;
  if (height === null || (height !== undefined && height <= 0)) errors.height = '最高高さを数値で入力してください';
  if (Object.keys(errors).length > 0 || !form.usage) return { building: null, errors };

  // 各階の用途:今の階の一覧にある階で、入力のあるものだけ
  const floorUses = Object.fromEntries(
    floors.map((f) => [f, (form.floorUses?.[f] ?? '').trim()] as const).filter(([, v]) => v),
  );
  const { capacityFallback: _fallback, floorStaff: _staff, floorOther: _other, floorUses: _uses, height: _height, ...rest } = form;
  void _uses;
  void _height;
  void _fallback;
  void _staff;
  void _other;
  return {
    building: {
      ...rest,
      label: form.label.trim(),
      usage: form.usage,
      renovation: normalizeRenovation(r, renovationArea),
      // 16項はテナントの用途から自動設定(重複を除き入力順)
      subUsages: composite ? [...new Set(tenants.map((t) => t.usage).filter((u): u is UsageCategory => !!u))] : [],
      tenants: composite ? tenants : [],
      capacity: summary.total ?? 0,
      floorCapacities: summary.byFloor,
      ...(Object.keys(summary.partsByFloor).length ? { floorCapacityParts: summary.partsByFloor } : {}),
      floorAreas: areas.byFloor,
      ...(Object.keys(floorUses).length ? { floorUses } : {}),
      ...(height ? { height } : {}),
      openingRecords: openings.records,
      ...nums,
    },
    errors: {},
  };
}

/**
 * 増改築の入力を保存用に整える。
 * 「無」の場合は場所・面積・時期を持たない(写真は有無に関わらず残す)。何も入力が無ければ undefined。
 */
function normalizeRenovation(r: RenovationForm, area: number | undefined): RenovationInfo | undefined {
  if (r.status === null && r.photoIds.length === 0) return undefined;
  const yes = r.status === 'yes';
  const captions = Object.fromEntries(
    Object.entries(r.photoCaptions).filter(([id, c]) => r.photoIds.includes(id) && c.trim()),
  );
  return {
    status: r.status,
    location: yes ? r.location.trim() : '',
    ...(yes && area !== undefined ? { area } : {}),
    period: yes ? r.period.trim() : '',
    photoIds: r.photoIds,
    photoCaptions: captions,
  };
}

/**
 * 収容人員が未入力か(任意入力のため、未入力の棟は画面で警告する)。
 * 0人と入力した場合(駐輪場など)は入力済みとして警告しない(利用者の指示:2026年12月15日)。
 * 未入力の棟は0人として保存するため、階ごと(16項はテナント)に入力があるかで見分ける。
 */
export function capacityMissing(b: Pick<BuildingInfo, 'capacity'> & Partial<Pick<BuildingInfo, 'floorCapacities' | 'tenants'>>): boolean {
  if (b.capacity > 0) return false;
  if (Object.keys(b.floorCapacities ?? {}).length > 0) return false;
  return !(b.tenants ?? []).some((t) => t.capacity !== undefined);
}
