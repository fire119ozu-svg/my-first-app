/**
 * 防火対象物台帳(台帳表・台帳裏・棟別・立入検査表・テナント台帳)。
 * 利用者から受け取った台帳の Excel の枠に、案件の情報を書き込む。
 * 防災管理が必要な棟がある場合は「台帳表（防災）」、それ以外は「台帳表（防火）」を使う(利用者の指示)。
 *
 * アプリに入力欄の無い項目(敷地番号・所有者・用途地域・届出年月日など)は空欄のまま出力し、査察員が記入する。
 */
import type ExcelJS from 'exceljs';
import { CHECKLIST_ITEMS, getChecklistItem } from '../../data/checklistItems';
import { getUsageInfo } from '../../data/usageCategories';
import { floorKeys } from '../../logic/floors';
import { evaluateCondition } from '../../logic/extractChecklist';
import { buildingName, checklistOf, entryKey } from '../../logic/inspectionCase';
import { judgeRecord } from '../../logic/openings';
import type {
  BuildingInfo,
  FacilityType,
  NotificationType,
  FireEquipmentType,
  FloorKey,
  InspectionCase,
  Tenant,
  UsageCategory,
} from '../../types/inspection';
import { toWareki } from '../officialFormat';
import { addLayoutSheet, put, putFit } from './layout';

type Worksheet = ExcelJS.Worksheet;

// ---------------------------------------------------------------------------
// 判定・表記
// ---------------------------------------------------------------------------

/** 防災管理の対象となる用途(令第46条) */
const DISASTER_USAGES = new Set<string>([
  '1', '2', '3', '4', '5イ', '6', '7', '8', '9', '10', '11', '12', '13イ', '15', '16', '17',
]);

function usageGroup(code: UsageCategory): string {
  if (code === '5イ' || code === '13イ') return code;
  const m = code.match(/^(\d+)/);
  return m ? m[1] : code;
}

/**
 * 防災管理(法第36条)が必要か(令第46条。地階を除く階数と延べ面積で簡略に判定)。
 * 11階以上:1万㎡以上、5〜10階:2万㎡以上、4階以下:5万㎡以上。地下街(16の2)は1000㎡以上。
 */
export function needsDisasterManagement(b: BuildingInfo): boolean {
  if (b.usage === '16の2') return b.totalFloorArea >= 1000;
  const usages = b.usage.startsWith('16') ? [b.usage, ...b.subUsages] : [b.usage];
  if (!usages.some((u) => DISASTER_USAGES.has(usageGroup(u)) && u !== '16の3')) return false;
  const threshold = b.floorsAbove >= 11 ? 10000 : b.floorsAbove >= 5 ? 20000 : 50000;
  return b.totalFloorArea >= threshold;
}

/** 項の表記(例:3ロ → 3項ロ、16の2 → 16の2項) */
export function usageText(code: UsageCategory | ''): string {
  if (!code) return '';
  const m = code.match(/^(\d+(?:の\d+)?)(.*)$/);
  return m ? `${m[1]}項${m[2]}` : code;
}

const num = (n: number | undefined) => (n === undefined || !Number.isFinite(n) || n <= 0 ? '' : n);

/** 和暦の年・月・日(例:2026-12-03 → ['R8', 12, 3]) */
function warekiParts(iso: string): [string, number, number] | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const reiwa = y > 2019 || (y === 2019 && mo >= 5);
  return [reiwa ? `R${y - 2018}` : `H${y - 1988}`, mo, d];
}

// ---------------------------------------------------------------------------
// 判定記号(立入検査表)
// ---------------------------------------------------------------------------

/**
 * 立入検査表の記号。
 * 消防用設備等以外:適=○、否=×。
 * 消防用設備等:適=○、否で未設置=×(未設置又は著しく機能に影響を及ぼす不備)、否で設置済み=△(○・×以外)。
 * 該当なし・任意・未判定・抽出されていない項目は空欄。
 */
function mark(c: InspectionCase, b: BuildingInfo, itemId: string): string {
  if (!checklistOf(c, b.id).includes(itemId)) return '';
  const result = c.entries[entryKey(b.id, itemId)]?.result;
  if (result === 'compliant') return '○';
  if (result !== 'nonCompliant') return '';
  const eq = getChecklistItem(itemId)?.equipment;
  if (!eq) return '×';
  return b.installedEquipment.includes(eq) ? '△' : '×';
}

/**
 * 棟別の設置基準及び現状。required:用途・規模から設置義務あり(設置済みかどうかに関係なく抽出条件で判定)、
 * installed:設置済み。どちらでもなければ null
 */
function equipmentMark(b: BuildingInfo, eq: FireEquipmentType): { required: boolean; installed: boolean } | null {
  const item = CHECKLIST_ITEMS.find((i) => i.equipment === eq);
  const required = item ? evaluateCondition(item.condition, { ...b, installedEquipment: [] }) : false;
  const installed = b.installedEquipment.includes(eq);
  return required || installed ? { required, installed } : null;
}

/**
 * その階に設置する設備か(設置基準の階の決まりが明らかなもののみ。それ以外は全階)。
 * 連結散水設備:地階、連結送水管:3階以上(放水口)、非常コンセント設備:11階以上、避難器具:1階・11階以上を除く
 */
export function floorApplies(eq: FireEquipmentType, floor: FloorKey): boolean {
  const basement = floor.startsWith('B');
  const n = basement ? 0 : Number(floor);
  switch (eq) {
    case 'connectedSprinkler':
      return basement;
    case 'standpipe':
      return n >= 3;
    case 'emergencyOutlet':
      return n >= 11;
    case 'evacuationDevice':
      return basement || (n >= 2 && n <= 10);
    default:
      return true;
  }
}

/** 項を数字と枝に分ける(例:16イ → ['16', 'イ']、6イ(1) → ['6', 'イ(1)']、16の2 → ['16の2', '']) */
function splitUsage(code: UsageCategory): [string, string] {
  const m = code.match(/^(\d+(?:の\d+)?)(.*)$/);
  return m ? [m[1], m[2]] : [code, ''];
}

// ---------------------------------------------------------------------------
// シート名
// ---------------------------------------------------------------------------

/** Excel のシート名に使えない文字を除き、31文字以内で重複しない名前にする */
function sheetName(wb: ExcelJS.Workbook, base: string): string {
  const clean = base.replace(/[\\/?*[\]:]/g, '').slice(0, 31);
  let name = clean;
  for (let i = 2; wb.worksheets.some((w) => w.name === name); i++) {
    const suffix = `_${i}`;
    name = clean.slice(0, 31 - suffix.length) + suffix;
  }
  return name;
}

/** 棟が複数のときはシート名に棟名を付ける */
function perBuilding(c: InspectionCase, base: string, b: BuildingInfo, i: number): string {
  return c.buildings.length > 1 ? `${base}(${buildingName(b, i)})` : base;
}

// ---------------------------------------------------------------------------
// 台帳表・台帳裏
// ---------------------------------------------------------------------------

function addFront(wb: ExcelJS.Workbook, c: InspectionCase) {
  const disaster = c.buildings.some(needsDisasterManagement);
  const ws = addLayoutSheet(wb, 'omote', sheetName(wb, disaster ? '台帳表（防災）' : '台帳表（防火）'));
  if (disaster) {
    put(ws, 'A13', '防火・防災管理');
    put(ws, 'W13', '統括防火\n防災管理');
    put(ws, 'A27', '統括防火・防災管理');
  }
  const s = c.site;
  putFit(ws, 'F3', s.name, { wrap: true });
  putFit(ws, 'Y3', s.address, { wrap: true });
  const rep = s.representative;
  if (rep) {
    const title = [rep.title, rep.name].map((x) => x.trim()).filter(Boolean).join('　');
    putFit(ws, 'G5', [rep.org?.trim(), title].filter(Boolean).join('\n'), { wrap: true, size: 9 });
  }
  // 管理権原(いずれかの棟で分かれていれば複数)・統括防火管理の要否
  put(ws, 'Q13', c.buildings.some((b) => b.hasMultipleOwners) ? '複数' : '単一');
  put(ws, 'AA13', c.buildings.some((b) => checklistOf(c, b.id).includes('FM-004')) ? '要' : '否');

  // 敷地内棟別概要表(10棟まで)
  c.buildings.slice(0, 10).forEach((b, i) => {
    const r = 41 + i * 2;
    put(ws, `A${r}`, i + 1);
    putFit(ws, `C${r}`, buildingName(b, i), { wrap: true });
    put(ws, `P${r}`, num(b.floorsAbove));
    put(ws, `R${r}`, num(b.floorsBelow) || (b.floorsAbove ? 0 : ''));
    put(ws, `T${r}`, num(b.totalFloorArea));
    ws.getCell(`T${r}`).numFmt = '#,##0.##';
    ws.getCell(`AB${r}`).value = num(b.capacity) || '';
  });
  // 原本の計算式の結果(0)は消す(従業者等・その他の内訳はアプリに無い)
  for (let i = 0; i < 10; i++) {
    const r = 41 + i * 2;
    if (i >= c.buildings.length) ws.getCell(`AB${r}`).value = '';
    ws.getCell(`AF${r}`).value = '';
  }
  const total = c.buildings.reduce((sum, b) => sum + (b.capacity || 0), 0);
  ws.getCell('AI37').value = total || '';
}

/** 台帳裏の届出の区分に書く設備の名前(火を使用する設備等の設置届) */
const FIRE_EQUIPMENT_NAMES: [FacilityType, string][] = [
  ['furnace', '炉'],
  ['boiler', 'ボイラー・給湯湯沸設備'],
  ['kitchen', '厨房設備'],
  ['heater', '暖房機・ストーブ'],
  ['substation', '変電設備・発電設備'],
  ['storageBattery', '蓄電池設備'],
];

/**
 * 台帳裏の各種届出事項(利用者の記入例:2026年12月3日)。条例の届出のうち届出済みのもの:
 * 使用開始届、火を使用する設備等の設置届は設備ごと(区分に設備名)、少量危険物・指定可燃物の貯蔵取扱届。
 * 防火管理者選任届・消防計画は台帳表の防火管理の欄に書く様式なので、ここには書かない。
 * 届出年月日・番号・場所はアプリに無いので空欄(棟が複数のときは場所等の欄に棟名)
 */
export function backNotificationRows(c: InspectionCase): [string, string][] {
  const multi = c.buildings.length > 1;
  return c.buildings.flatMap((b, i) => {
    const where = multi ? buildingName(b, i) : '';
    const done = (n: NotificationType) => b.notifications[n] === 'submitted';
    const rows: string[] = [];
    if (done('useStartNotice')) rows.push('防火対象物使用開始届');
    if (done('fireEquipmentNotice')) {
      const names = FIRE_EQUIPMENT_NAMES.filter(([f]) => b.facilities.includes(f)).map(([, name]) => name);
      rows.push(...(names.length ? names : ['火を使用する設備等の設置届']));
    }
    if (done('smallHazmatNotice')) rows.push('少量危険物貯蔵取扱届');
    if (done('designatedCombustiblesNotice')) rows.push('指定可燃物貯蔵取扱届');
    return rows.map((r): [string, string] => [r, where]);
  });
}

function addBack(wb: ExcelJS.Workbook, c: InspectionCase) {
  const ws = addLayoutSheet(wb, 'ura', sheetName(wb, '台帳裏'));
  backNotificationRows(c)
    .slice(0, 13)
    .forEach(([text, where], i) => {
      putFit(ws, `B${2 + i}`, text, { shrink: true, horizontal: 'center' });
      putFit(ws, `R${2 + i}`, where, { shrink: true });
    });
}

// ---------------------------------------------------------------------------
// 棟別(1枚に7階まで。8階以上は「棟別 裏」へ続ける)
// ---------------------------------------------------------------------------

const FLOOR_COLS = ['G', 'I', 'K', 'M', 'O', 'Q', 'S'];

/** 棟別の設置基準及び現状の行(設備 → 行) */
const EQUIPMENT_ROWS: [FireEquipmentType, number][] = [
  ['extinguisher', 36],
  ['indoorHydrant', 37],
  ['sprinkler', 38],
  ['specialExtinguishing', 39],
  ['autoFireAlarm', 42],
  ['emergencyAlarm', 43],
  ['fireDeptNotification', 44],
  ['evacuationDevice', 46],
  ['guideLight', 48],
  ['smokeExhaust', 49],
  ['connectedSprinkler', 50],
  ['standpipe', 51],
  ['emergencyOutlet', 52],
];

/** 階ごとの無窓階の判定(有効開口部の記録があればその判定、無窓階なしなら全階「非」) */
function windowless(b: BuildingInfo, floor: FloorKey): string {
  if (floor.startsWith('B')) return '';
  const rec = b.openingRecords.find((r) => r.floor === floor);
  const result = rec ? judgeRecord(rec).result : null;
  if (result === 'windowless') return '該';
  if (result === 'normal') return '非';
  return b.hasWindowlessFloor ? '' : '非';
}

/** 階ごとの用途(16項はテナントの用途) */
function floorUsage(b: BuildingInfo, floor: FloorKey): string {
  if (!b.usage.startsWith('16')) return '';
  const usages = [...new Set(b.tenants.filter((t) => t.floor === floor && t.usage).map((t) => usageText(t.usage)))];
  return usages.join('・');
}

function addBuildingSheets(wb: ExcelJS.Workbook, c: InspectionCase, b: BuildingInfo, index: number) {
  const floors = floorKeys(b);
  const pages = Math.max(1, Math.ceil(floors.length / FLOOR_COLS.length));
  const [usageNo, usageSub] = splitUsage(b.usage);
  // 設備ごとの設置基準(要)と現状(有/無)。各階に同じ記号を書く(階ごとの設置基準は判定していない)
  const equipmentMarks = EQUIPMENT_ROWS.map(([eq, row]) => [row, equipmentMark(b, eq), eq] as const);
  const extraRows: [number, string, FireEquipmentType][] = [];
  if (equipmentMark(b, 'outdoorHydrant')) extraRows.push([41, '屋外消火栓設備', 'outdoorHydrant']);
  const alarm = (['gasLeakAlarm', 'leakageAlarm'] as const).find((eq) => equipmentMark(b, eq));
  if (alarm) extraRows.push([45, alarm === 'gasLeakAlarm' ? 'ガス漏れ火災警報設備' : '漏電火災警報器', alarm]);

  for (let p = 0; p < pages; p++) {
    const base = p === 0 ? '棟別 表' : pages > 2 ? `棟別 裏${p}` : '棟別 裏';
    const ws = addLayoutSheet(wb, 'tobetsu', sheetName(wb, perBuilding(c, base, b, index)));
    // 見出し(棟番号・項・用途など)は1枚目のみ。続きの「棟別 裏」は階の欄だけ書く(記入例のとおり)
    if (p === 0) {
      put(ws, 'M1', `高層建築物（${b.isHighRise ? '該' : '非'}）`);
      putFit(ws, 'V1', String(index + 1).padStart(3, '0'), { horizontal: 'center' });
      putFit(ws, 'B5', usageNo, { horizontal: 'center', shrink: true });
      putFit(ws, 'D5', usageSub, { horizontal: 'left', shrink: true });
      putFit(ws, 'G5', getUsageInfo(b.usage).label, { wrap: true, size: 8 });
      putFit(ws, 'K5', b.isSingleStaircase ? '該当' : '非該当', { horizontal: 'center', shrink: true });
      putFit(ws, 'N5', c.buildings.length > 1 ? `${c.site.name} ${buildingName(b, index)}` : c.site.name, { wrap: true });
      if (b.renovation?.status === 'yes') {
        putFit(ws, 'Q13', b.renovation.location, { shrink: true });
        put(ws, 'Q15', b.renovation.area ? `${b.renovation.area}㎡` : '');
      }
      if (equipmentMark(b, 'specialExtinguishing')) putFit(ws, 'B39', '特殊消火', { shrink: true, size: 8 });
      for (const [row, label] of extraRows) putFit(ws, `A${row}`, label, { shrink: true });
    }

    const pageFloors = floors.slice(p * FLOOR_COLS.length, (p + 1) * FLOOR_COLS.length);
    pageFloors.forEach((f, i) => {
      const col = FLOOR_COLS[i];
      const next = String.fromCharCode(col.charCodeAt(0) + 1); // 現状の列(G→H、I→J…)
      putFit(ws, `${col}19`, f, { horizontal: 'center', shrink: true });
      const w = windowless(b, f);
      if (w) put(ws, `${col}21`, w);
      const area = b.floorAreas[f];
      if (area) {
        putFit(ws, `${col}23`, area, { horizontal: 'right', shrink: true });
        ws.getCell(`${col}23`).numFmt = '#,##0.00';
      }
      putFit(ws, `${col}25`, floorUsage(b, f), { shrink: true, size: 8, horizontal: 'center' });
      // 設置基準及び現状:設置義務があれば基準の列に「要」、設置済みなら現状の列に「有」
      // (未設置の現状は「無」か代替かを査察員が判断するので空欄。義務なしで設置済みの設備は設置階が分からないので備考に書く)
      const rows = [...equipmentMarks, ...extraRows.map(([row, , eq]) => [row, equipmentMark(b, eq), eq] as const)];
      for (const [row, m, eq] of rows) {
        if (!m?.required || !floorApplies(eq, f)) continue;
        putFit(ws, `${col}${row}`, '要', { horizontal: 'center' });
        if (m.installed) putFit(ws, `${next}${row}`, '有', { horizontal: 'center' });
      }
    });
    if (p === 0) {
      for (const [row, m] of [...equipmentMarks, ...extraRows.map(([row, , eq]) => [row, equipmentMark(b, eq)] as const)]) {
        if (m && !m.required && m.installed) putFit(ws, `U${row}`, '設置あり', { shrink: true, size: 9 });
      }
    }
    // 延べ面積は最後の1枚の計の欄に
    if (p === pages - 1 && b.totalFloorArea > 0) {
      putFit(ws, 'U23', b.totalFloorArea, { horizontal: 'right', shrink: true });
      ws.getCell('U23').numFmt = '#,##0.00';
    }
  }
}

// ---------------------------------------------------------------------------
// 立入検査表(法令・条例。今回の検査を1回目の列に記入)
// ---------------------------------------------------------------------------

/** 法令(表):行 → 項目ID */
const HOUREI1_ROWS: [number, string][] = [
  [27, 'FM-001'],
  [29, 'FM-002'],
  [31, 'FM-003'],
  [35, 'FM-004'],
  [64, 'FR-001'],
];

/** 法令(裏):行 → 項目ID */
const HOUREI2_ROWS: [number, string][] = [
  [5, 'NT-005'],
  [7, 'FM-005'],
  [11, 'EV-001'],
  [13, 'EV-002'],
  [15, 'EQ-001'],
  [17, 'EQ-002'],
  [19, 'EQ-003'],
  [25, 'EQ-004'],
  [27, 'EQ-006'],
  [29, 'EQ-005'],
  [33, 'EQ-007'],
  [35, 'EQ-008'],
  [37, 'EQ-017'],
  [39, 'EQ-012'],
  [41, 'EQ-015'],
  [43, 'EQ-010'],
  [45, 'EQ-011'],
];

function putMark(ws: Worksheet, addr: string, m: string) {
  if (!m) return;
  putFit(ws, addr, m, { horizontal: 'center', size: 11 });
}

function addInspectionSheets(wb: ExcelJS.Workbook, c: InspectionCase, b: BuildingInfo, index: number) {
  const date = warekiParts(c.inspectionDate);
  const inspector = c.inspectors[0]?.name.trim() ?? '';

  // 法令(表)
  const h1 = addLayoutSheet(wb, 'hourei1', sheetName(wb, perBuilding(c, '新検査項目・法令(表)', b, index)));
  const [usageNo, usageSub] = splitUsage(b.usage);
  put(h1, 'F3', usageNo);
  put(h1, 'I3', usageSub);
  putFit(h1, 'C5', c.buildings.length > 1 ? `${c.site.name} ${buildingName(b, index)}` : c.site.name, { shrink: true });
  putFit(h1, 'C7', c.site.address, { shrink: true });
  if (date) {
    putFit(h1, 'Q3', date[0], { horizontal: 'center', shrink: true });
    putFit(h1, 'Q5', date[1], { horizontal: 'center' });
    putFit(h1, 'Q6', date[2], { horizontal: 'center' });
  }
  putFit(h1, 'Q7', inspector, { wrap: true, size: 8, horizontal: 'center' });
  for (const [row, id] of HOUREI1_ROWS) putMark(h1, `Q${row}`, mark(c, b, id));

  // 法令(裏)
  const h2 = addLayoutSheet(wb, 'hourei2', sheetName(wb, perBuilding(c, '新検査項目・法令(裏)', b, index)));
  for (const [row, id] of HOUREI2_ROWS) putMark(h2, `Q${row}`, mark(c, b, id));
  // 消火設備・警報設備の空き行に、屋外消火栓・特殊消火設備・ガス漏れ/漏電を記入
  const extra: [number, string, string][] = [
    [21, 'EQ-013', '屋外消火栓設備'],
    [23, 'EQ-016', '特殊消火設備'],
  ];
  const alarmId = ['EQ-014', 'EQ-009'].find((id) => checklistOf(c, b.id).includes(id));
  if (alarmId) extra.push([31, alarmId, alarmId === 'EQ-014' ? 'ガス漏れ火災警報設備' : '漏電火災警報器']);
  for (const [row, id, label] of extra) {
    if (!checklistOf(c, b.id).includes(id)) continue;
    putFit(h2, `G${row}`, label, { shrink: true });
    putMark(h2, `Q${row}`, mark(c, b, id));
  }

  // 条例(表):火を使用する設備等は細目ごとの判定が無いため、検査年のみ記入
  const j1 = addLayoutSheet(wb, 'jourei1', sheetName(wb, perBuilding(c, '新検査項目・条例(表)', b, index)));
  if (date) putFit(j1, 'R1', date[0], { horizontal: 'center', shrink: true });

  // 条例(裏):少量危険物の届出・客席の避難通路・避難口の施錠
  const j2 = addLayoutSheet(wb, 'jourei2', sheetName(wb, perBuilding(c, '新検査項目・条例（裏）', b, index)));
  putMark(j2, 'R13', mark(c, b, 'NT-003'));
  const seatRow = /^1[イロ]$/.test(b.usage) ? 37 : b.usage === '2イ' || b.usage === '3ロ' ? 39 : b.usage === '4' ? 41 : 0;
  if (seatRow) putMark(j2, `R${seatRow}`, mark(c, b, 'EV-004'));
  putMark(j2, 'R47', mark(c, b, 'EV-003'));
}

// ---------------------------------------------------------------------------
// テナント台帳(1枚15件)
// ---------------------------------------------------------------------------

const TENANTS_PER_SHEET = 15;

function addTenantSheets(wb: ExcelJS.Workbook, c: InspectionCase) {
  const multi = c.buildings.length > 1;
  const tenants: [Tenant, string][] = c.buildings.flatMap((b, i) =>
    b.tenants.map((t): [Tenant, string] => [t, multi ? buildingName(b, i) : '']),
  );
  const pages = Math.max(1, Math.ceil(tenants.length / TENANTS_PER_SHEET));
  for (let p = 0; p < pages; p++) {
    const ws = addLayoutSheet(wb, 'tenant', sheetName(wb, 'テナント台帳'));
    // 原本どおり標題はヘッダーに置く
    ws.headerFooter = { oddHeader: '&C&18テ ナ ン ト 台 帳' };
    if (c.inspectionDate) putFit(ws, 'G1', `${toWareki(c.inspectionDate)}現在状況`, { horizontal: 'right' });
    tenants.slice(p * TENANTS_PER_SHEET, (p + 1) * TENANTS_PER_SHEET).forEach(([t, bName], i) => {
      const r = 5 + i * 2;
      if (t.floor) putFit(ws, `A${r}`, t.floor, { horizontal: 'center' });
      putFit(ws, `B${r}`, t.name, { wrap: true });
      putFit(ws, `D${r}`, usageText(t.usage), { horizontal: 'center', shrink: true });
      if (t.area) {
        putFit(ws, `E${r}`, t.area, { horizontal: 'right' });
        ws.getCell(`E${r}`).numFmt = '#,##0.##"㎡"';
      }
      const notes = [bName, t.capacity ? `収容人員 ${t.capacity}人` : ''].filter(Boolean).join('\n');
      putFit(ws, `I${r}`, notes, { wrap: true, size: 8 });
    });
  }
}

// ---------------------------------------------------------------------------

/** 台帳一式を追加する(台帳表・台帳裏・棟別・立入検査表・テナント台帳) */
export function addLedgerSheets(wb: ExcelJS.Workbook, c: InspectionCase) {
  addFront(wb, c);
  addBack(wb, c);
  c.buildings.forEach((b, i) => addBuildingSheets(wb, c, b, i));
  c.buildings.forEach((b, i) => addInspectionSheets(wb, c, b, i));
  addTenantSheets(wb, c);
}
