/**
 * 防火対象物台帳(台帳表・台帳裏・棟別・立入検査表・テナント台帳)。
 * 利用者から受け取った台帳の Excel の枠に、案件の情報を書き込む。
 * 防災管理が必要な棟がある場合は「台帳表（防災）」、それ以外は「台帳表（防火）」を使う(利用者の指示)。
 *
 * アプリに入力欄の無い項目(所有者など)は空欄のまま出力し、査察員が記入する。
 */
import type ExcelJS from 'exceljs';
import { getChecklistItem } from '../../data/checklistItems';
import { getUsageInfo } from '../../data/usageCategories';
import { floorKeys, floorLabel } from '../../logic/floors';
import { floorEquipmentMark } from '../../logic/floorRequirements';
import { buildingName, checklistOf, entryKey } from '../../logic/inspectionCase';
import { judgeRecord } from '../../logic/openings';
import { RECORD_ITEMS, recordName, recordsOf } from '../../logic/phases';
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
import { isCompliant } from '../../types/inspection';
import { formatPhone, spacedName, toWareki } from '../officialFormat';
import { circleText } from '../shapes';
import { FIRE_ZONES } from '../../data/siteCodes';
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
 * 消防用設備等以外:適=○、否=×。適法未設は適と同じ○。
 * 消防用設備等:適=○、否で未設置=×(未設置又は著しく機能に影響を及ぼす不備)、否で設置済み=△(○・×以外)。
 * 該当なし・任意・未判定・抽出されていない項目は空欄。
 */
function mark(c: InspectionCase, b: BuildingInfo, itemId: string): string {
  if (!checklistOf(c, b.id).includes(itemId)) return '';
  const result = c.entries[entryKey(b.id, itemId)]?.result;
  if (isCompliant(result)) return '○';
  if (result !== 'nonCompliant') return '';
  const eq = getChecklistItem(itemId)?.equipment;
  if (!eq) return '×';
  return b.installedEquipment.includes(eq) ? '△' : '×';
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
  // 敷地番号(署所-項-地区-番号)は手で入力する欄。「02」のような先頭の0が消えないよう文字列の書式にする
  // (利用者の指摘:2026年12月24日)。入力した番号は上下左右とも中央(2026年12月30日、利用者の指示)。
  // 書式の object は他のセルと共有していることがあるので複製して変える
  for (const a of ['Z1', 'AD1', 'AH1', 'AK1']) {
    const cell = ws.getCell(a);
    cell.style = {
      ...cell.style,
      numFmt: '@',
      alignment: { ...cell.style.alignment, horizontal: 'center', vertical: 'middle' },
    };
  }
  const s = c.site;
  // 敷地番号・用途地域・防火地域(対象物情報で入力。試験版:2027年1月2日、利用者の指示)
  const no = s.siteNumber;
  if (no) {
    ([['Z1', no.office], ['AD1', no.usage], ['AH1', no.district], ['AK1', no.number]] as const).forEach(([addr, v]) => {
      if (v) ws.getCell(addr).value = v;
    });
  }
  if (s.zoning) putFit(ws, 'E11', s.zoning, { shrink: true, horizontal: 'center' });
  const zone = FIRE_ZONES.find(([v]) => v === s.fireZone)?.[1];
  if (zone) circleText(ws, 11, 18, 12, 26, zone);
  putFit(ws, 'F3', s.name, { wrap: true });
  putFit(ws, 'Y3', s.address, { wrap: true });
  // 敷地面積(「敷地面積」の見出しと「㎡」の間の欄)
  if (s.siteArea !== undefined) {
    put(ws, 'AE11', s.siteArea);
    ws.getCell('AE11').numFmt = Number.isInteger(s.siteArea) ? '#,##0' : '#,##0.00';
    ws.getCell('AE11').alignment = { ...ws.getCell('AE11').alignment, horizontal: 'right', vertical: 'middle' };
  }
  const rep = s.representative;
  if (rep) {
    const title = [rep.title.trim(), spacedName(rep.name)].filter(Boolean).join('　');
    putFit(ws, 'G5', [rep.org?.trim(), title].filter(Boolean).join('\n'), { wrap: true, size: 9 });
  }
  // 相手方の電話番号は所有者のTEL、緊急連絡先は夜間等連絡氏名・TEL(利用者の指示:2026年12月12日)
  // 緊急連絡先は氏名とTELを2行で
  const emergency = [s.emergencyName?.trim(), s.emergencyPhone?.trim() ? formatPhone(s.emergencyPhone) : '']
    .filter(Boolean)
    .join('\n');
  for (const [addr, text] of [['AE7', s.phone?.trim() ? formatPhone(s.phone) : ''], ['Y5', emergency]] as const) {
    if (!text) continue;
    putFit(ws, addr, text, { wrap: true });
    const cell = ws.getCell(addr);
    cell.alignment = { ...cell.alignment, vertical: 'middle' };
  }
  // 管理権原(いずれかの棟で分かれていれば複数)・統括防火管理の要否
  // 選択肢は原本の文字のまま、選んだほうを丸で囲む
  circleText(ws, 13, 17, 14, 22, c.buildings.some((b) => b.hasMultipleOwners) ? '複数' : '単一');
  circleText(ws, 13, 27, 14, 30, c.buildings.some((b) => checklistOf(c, b.id).includes('FM-004')) ? '要' : '否');

  // 敷地内棟別概要表(10棟まで)
  c.buildings.slice(0, 10).forEach((b, i) => {
    const r = 41 + i * 2;
    put(ws, `A${r}`, i + 1);
    putFit(ws, `C${r}`, buildingName(b, i), { wrap: true });
    put(ws, `P${r}`, num(b.floorsAbove));
    put(ws, `R${r}`, num(b.floorsBelow) || (b.floorsAbove ? 0 : ''));
    const area = num(b.totalFloorArea);
    put(ws, `T${r}`, area);
    ws.getCell(`T${r}`).numFmt = Number.isInteger(area) ? '#,##0' : '#,##0.##';
    ws.getCell(`AB${r}`).value = num(b.capacity) || '';
    // 従業者等・その他(㎡割):すべての階に内訳がある棟のみ(内訳の無い以前のデータが混じると合計が合わないため)
    const parts = capacityPartsTotal(b);
    ws.getCell(`AF${r}`).value = parts ? parts.staff : '';
    if (parts) ws.getCell(`AJ${r}`).value = parts.other;
    // 欄の中央にそろえる。延べ面積は高さのみ中央で右寄せ(利用者の指示:2026年12月3日)
    for (const col of ['A', 'C', 'P', 'R', 'AB', 'AF', 'AJ']) {
      const cell = ws.getCell(`${col}${r}`);
      cell.alignment = { ...cell.alignment, horizontal: 'center', vertical: 'middle' };
    }
    const t = ws.getCell(`T${r}`);
    t.alignment = { ...t.alignment, horizontal: 'right', vertical: 'middle' };
  });
  // 原本の計算式の結果(0)は消す
  for (let i = c.buildings.length; i < 10; i++) {
    const r = 41 + i * 2;
    ws.getCell(`AB${r}`).value = '';
    ws.getCell(`AF${r}`).value = '';
  }
  const total = c.buildings.reduce((sum, b) => sum + (b.capacity || 0), 0);
  ws.getCell('AI37').value = total || '';
}

/** 棟の収容人員の内訳の合計(収容人員のある階すべてに内訳がある場合のみ) */
export function capacityPartsTotal(b: BuildingInfo): { staff: number; other: number } | null {
  const parts = b.floorCapacityParts ?? {};
  const floors = Object.entries(b.floorCapacities).filter(([, v]) => v > 0).map(([f]) => f);
  if (!floors.length || floors.some((f) => !parts[f])) return null;
  return floors.reduce(
    (s, f) => ({ staff: s.staff + (parts[f].staff ?? 0), other: s.other + (parts[f].other ?? 0) }),
    { staff: 0, other: 0 },
  );
}

/** 台帳裏の届出の区分に書く設備の名前(火を使用する設備等の設置届) */
const FIRE_EQUIPMENT_NAMES: [FacilityType, string][] = [
  ['furnace', '炉'],
  ['boiler', 'ボイラー・給湯湯沸設備'],
  ['kitchen', '厨房設備'],
  ['heater', '暖房機・ストーブ'],
  ['generator', '発電設備'],
  ['substation', '変電設備'],
  ['storageBattery', '蓄電池設備'],
];

/** 台帳裏の各種届出事項の1行:区分・届出年月日・番号・場所等必要事項 */
export type BackRow = [kind: string, date: string, number: string, where: string];

/** 届出年月日を和暦で(例:2026-12-03 → R8.12.3。立入検査表の検査年月日と同じ書き方) */
function warekiShort(iso: string): string {
  const p = warekiParts(iso);
  return p ? `${p[0]}.${p[1]}.${p[2]}` : '';
}

/**
 * 台帳裏の各種届出事項(利用者の記入例:2026年12月3日)。条例の届出:
 * 使用開始届、火を使用する設備等の設置届は設備ごと(区分に設備名)、少量危険物・指定可燃物の貯蔵取扱届。
 * 防火管理者選任届・消防計画は台帳表の防火管理の欄に書く様式なので、ここには書かない。
 * 現場チェックで記録した設備等(試験版:2027年1月2日、利用者の指示)は1件1行で、届出年月日(和暦)・番号・
 * 場所(階・場所、少量危険物・指定可燃物は数量も)を書く。記録の無い設備は、対象物情報で届出済みなら区分だけを書く
 * (棟が複数のときは場所等の欄の頭に棟名)
 */
export function backNotificationRows(c: InspectionCase): BackRow[] {
  const multi = c.buildings.length > 1;
  return c.buildings.flatMap((b, i) => {
    const bName = multi ? buildingName(b, i) : '';
    const done = (n: NotificationType) => b.notifications[n] === 'submitted';
    const rows: BackRow[] = [];
    const nameOnly = (kind: string) => rows.push([kind, '', '', bName]);
    const recorded = (itemId: string) =>
      recordsOf(c.entries[entryKey(b.id, itemId)]).map((r): BackRow => [
        recordName(itemId, r),
        warekiShort(r.date),
        r.number.trim(),
        [bName, r.floor ? floorLabel(r.floor) : '', r.place.trim(), (r.quantity ?? '').trim()].filter(Boolean).join(' '),
      ]);
    if (done('useStartNotice')) nameOnly('防火対象物使用開始届');
    // 火を使用する設備等:記録があればその行、無ければ届出済みのときに設備名だけ
    const fireItems = Object.keys(RECORD_ITEMS).filter((id) => id.startsWith('FU-'));
    const fireRecorded = new Set<string>();
    for (const id of fireItems) {
      const list = recorded(id);
      if (list.length) fireRecorded.add(id);
      rows.push(...list);
    }
    if (done('fireEquipmentNotice')) {
      const names = FIRE_EQUIPMENT_NAMES.filter(([f]) => b.facilities.includes(f) && !fireRecorded.has(itemOfFacility(f))).map(
        ([, name]) => name,
      );
      if (names.length) names.forEach(nameOnly);
      else if (fireRecorded.size === 0) nameOnly('火を使用する設備等の設置届');
    }
    for (const [id, notice] of [
      ['HZ-001', 'smallHazmatNotice'],
      ['HZ-002', 'designatedCombustiblesNotice'],
    ] as const) {
      const list = recorded(id);
      if (list.length) rows.push(...list);
      else if (done(notice)) nameOnly(RECORD_ITEMS[id].name);
    }
    return rows;
  });
}

/** 設備の種類 → 現場チェックの項目(変電設備・発電設備は FU-005) */
function itemOfFacility(f: FacilityType): string {
  if (f === 'substation' || f === 'generator') return 'FU-005';
  return Object.entries(RECORD_ITEMS).find(([, v]) => v.facility === f)?.[0] ?? '';
}

function addBack(wb: ExcelJS.Workbook, c: InspectionCase) {
  const ws = addLayoutSheet(wb, 'ura', sheetName(wb, '台帳裏'));
  backNotificationRows(c)
    .slice(0, 13)
    .forEach(([kind, date, number, where], i) => {
      const r = 2 + i;
      putFit(ws, `B${r}`, kind, { shrink: true, horizontal: 'center' });
      if (date) putFit(ws, `I${r}`, date, { horizontal: 'center' });
      // 番号は「第」と「号」の間(P列)
      if (number) putFit(ws, `P${r}`, number, { horizontal: 'center', shrink: true });
      putFit(ws, `R${r}`, where, { shrink: true });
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

/** 階ごとの用途(入力した各階の用途。未入力なら、16項はテナントの用途) */
function floorUsage(b: BuildingInfo, floor: FloorKey): string {
  const entered = b.floorUses?.[floor]?.trim();
  if (entered) return entered;
  if (!b.usage.startsWith('16')) return '';
  const usages = [...new Set(b.tenants.filter((t) => t.floor === floor && t.usage).map((t) => usageText(t.usage)))];
  return usages.join('・');
}

function addBuildingSheets(wb: ExcelJS.Workbook, c: InspectionCase, b: BuildingInfo, index: number) {
  const floors = floorKeys(b);
  const pages = Math.max(1, Math.ceil(floors.length / FLOOR_COLS.length));
  const [usageNo, usageSub] = splitUsage(b.usage);
  // 設置基準及び現状の行(空き行には、いずれかの階に記号が付く屋外消火栓・ガス漏れ/漏電を記入)
  const anyFloor = (eq: FireEquipmentType) => floors.some((f) => floorEquipmentMark(b, eq, f, c.site));
  const rows: [number, FireEquipmentType][] = EQUIPMENT_ROWS.map(([eq, row]) => [row, eq]);
  const labels: [number, string][] = [];
  if (anyFloor('outdoorHydrant')) {
    rows.push([41, 'outdoorHydrant']);
    labels.push([41, '屋外消火栓設備']);
  }
  const alarm = (['gasLeakAlarm', 'leakageAlarm'] as const).find(anyFloor);
  if (alarm) {
    rows.push([45, alarm]);
    labels.push([45, alarm === 'gasLeakAlarm' ? 'ガス漏れ火災警報設備' : '漏電火災警報器']);
  }

  for (let p = 0; p < pages; p++) {
    const base = p === 0 ? '棟別 表' : pages > 2 ? `棟別 裏${p}` : '棟別 裏';
    const ws = addLayoutSheet(wb, 'tobetsu', sheetName(wb, perBuilding(c, base, b, index)));
    // 見出し(棟番号・項・用途など)は1枚目のみ。続きの「棟別 裏」は階の欄だけ書く(記入例のとおり)
    if (p === 0) {
      circleText(ws, 1, 13, 2, 18, b.isHighRise ? '該' : '非');
      // 最高高さ(入力があるときのみ。原本の「最高高さ　　ｍ」の空白に数字を入れる)
      if (b.height) ws.getCell('I1').value = `最高高さ　${Math.round(b.height * 100) / 100}ｍ`;
      // 主要構造部:耐火構造(内装難燃)のときのみ「耐火」を丸で囲む(それ以外の区分は耐火・準耐火が分からない)
      if (b.structure === 'fireResistantFinish') circleText(ws, 17, 5, 18, 13, '耐火');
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
      // 特殊消火設備は設置する部分が分からないので備考に(任意設置)
      if (b.installedEquipment.includes('specialExtinguishing')) {
        putFit(ws, 'B39', '特殊消火', { shrink: true, size: 8 });
        putFit(ws, 'U39', '任(設置階を記入)', { shrink: true, size: 8 });
      }
      for (const [row, label] of labels) putFit(ws, `A${row}`, label, { shrink: true });
      // 消火器の備考に「基:」(基準の能力単位を手書きする。利用者の指示:2026年12月3日)
      putFit(ws, 'U36', '基:', { horizontal: 'left' });
    }

    const pageFloors = floors.slice(p * FLOOR_COLS.length, (p + 1) * FLOOR_COLS.length);
    pageFloors.forEach((f, i) => {
      const col = FLOOR_COLS[i];
      const next = String.fromCharCode(col.charCodeAt(0) + 1); // 現状の列(G→H、I→J…)
      putFit(ws, `${col}19`, f, { horizontal: 'center', shrink: true });
      const w = windowless(b, f);
      const ci = ws.getColumn(col).number;
      if (w) circleText(ws, 21, ci, 22, ci + 1, w);
      const area = b.floorAreas[f];
      if (area) {
        putFit(ws, `${col}23`, area, { horizontal: 'right', shrink: true });
        ws.getCell(`${col}23`).numFmt = '#,##0.00';
      }
      putFit(ws, `${col}25`, floorUsage(b, f), { shrink: true, size: 8, horizontal: 'center' });
      // 収容人員の内訳(従業者等・その他(㎡割))。内訳を入力した階のみ
      const parts = b.floorCapacityParts?.[f];
      if (parts) {
        putFit(ws, `${col}29`, parts.staff ?? 0, { horizontal: 'center', shrink: true });
        putFit(ws, `${col}31`, parts.other ?? 0, { horizontal: 'center', shrink: true });
      }
      // 設置基準及び現状:基準=要(設置義務あり)/任(義務なしで設置済み)、現状=有(設置済み。未設置は査察員が記入)
      for (const [row, eq] of rows) {
        const m = floorEquipmentMark(b, eq, f, c.site);
        if (!m) continue;
        putFit(ws, `${col}${row}`, m.standard, { horizontal: 'center' });
        // 消火器の現状は能力単位を手書きするので空欄(利用者の指示:2026年12月3日)
        if (m.current && eq !== 'extinguisher') putFit(ws, `${next}${row}`, m.current, { horizontal: 'center' });
      }
    });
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

/** 法令(表)の措置命令等の行(法第3条:11・13、法第5条:15〜21、法第5条の3:23・25) */
const ORDER_ROWS = [11, 13, 15, 17, 19, 21, 23, 25];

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

/**
 * 棟をまとめた記号(立入検査表は案件で1つ。利用者の指示:2026年12月3日)。
 * どれかの棟で違反(×)があれば×、次に△、適(○)の棟があれば○。抽出された棟が無ければ空欄
 */
function combinedMark(c: InspectionCase, buildings: BuildingInfo[], itemId: string): string {
  const marks = buildings.map((b) => mark(c, b, itemId));
  return ['×', '△', '○'].find((m) => marks.includes(m)) ?? '';
}

function addInspectionSheets(wb: ExcelJS.Workbook, c: InspectionCase) {
  const date = warekiParts(c.inspectionDate);
  const all = c.buildings;
  const mark = (id: string) => combinedMark(c, all, id);
  const extracted = (id: string) => all.some((b) => checklistOf(c, b.id).includes(id));

  // 法令(表)。項別は1棟目(主たる棟)の用途、名称は敷地の名称
  const h1 = addLayoutSheet(wb, 'hourei1', sheetName(wb, '新検査項目・法令(表)'));
  const [usageNo, usageSub] = splitUsage(all[0]?.usage ?? '');
  // 項別の数字・枝は欄の中央に(利用者の指示:2026年12月3日)
  putFit(h1, 'F3', usageNo, { horizontal: 'center' });
  putFit(h1, 'I3', usageSub, { horizontal: 'center' });
  putFit(h1, 'C5', c.site.name, { shrink: true });
  putFit(h1, 'C7', c.site.address, { shrink: true });
  if (date) {
    putFit(h1, 'Q3', date[0], { horizontal: 'center', shrink: true });
    putFit(h1, 'Q5', date[1], { horizontal: 'center' });
    putFit(h1, 'Q6', date[2], { horizontal: 'center' });
  }
  // 検査担当者氏名(Q7)は押印するので空欄(利用者の指示:2026年12月3日)
  // 措置命令等(法第3条・第5条・第5条の3)の8か所は、チェック項目に無いため初期値で○(利用者の指示:2026年12月3日)
  for (const row of ORDER_ROWS) putMark(h1, `Q${row}`, '○');
  for (const [row, id] of HOUREI1_ROWS) putMark(h1, `Q${row}`, mark(id));

  // 法令(裏)
  const h2 = addLayoutSheet(wb, 'hourei2', sheetName(wb, '新検査項目・法令(裏)'));
  for (const [row, id] of HOUREI2_ROWS) putMark(h2, `Q${row}`, mark(id));
  // 消火設備・警報設備の空き行に、屋外消火栓・特殊消火設備・ガス漏れ/漏電を記入
  const extra: [number, string, string][] = [
    [21, 'EQ-013', '屋外消火栓設備'],
    [23, 'EQ-016', '特殊消火設備'],
  ];
  const alarmId = ['EQ-014', 'EQ-009'].find(extracted);
  if (alarmId) extra.push([31, alarmId, alarmId === 'EQ-014' ? 'ガス漏れ火災警報設備' : '漏電火災警報器']);
  for (const [row, id, label] of extra) {
    if (!extracted(id)) continue;
    putFit(h2, `G${row}`, label, { shrink: true });
    putMark(h2, `Q${row}`, mark(id));
  }

  // 条例(表):火を使用する設備等は細目ごとの判定が無いため、検査年のみ記入
  const j1 = addLayoutSheet(wb, 'jourei1', sheetName(wb, '新検査項目・条例(表)'));
  if (date) putFit(j1, 'R1', date[0], { horizontal: 'center', shrink: true });

  // 条例(裏):少量危険物の届出・客席の避難通路・避難口の施錠
  const j2 = addLayoutSheet(wb, 'jourei2', sheetName(wb, '新検査項目・条例（裏）'));
  putMark(j2, 'R13', mark('NT-003'));
  // 客席の避難通路は棟の用途で行が決まる(1項=37、2項イ・3項ロ=39、4項=41)。同じ行の棟をまとめる
  const seatRow = (b: BuildingInfo) =>
    /^1[イロ]$/.test(b.usage) ? 37 : b.usage === '2イ' || b.usage === '3ロ' ? 39 : b.usage === '4' ? 41 : 0;
  for (const row of [37, 39, 41]) {
    const group = all.filter((b) => seatRow(b) === row);
    if (group.length) putMark(j2, `R${row}`, combinedMark(c, group, 'EV-004'));
  }
  putMark(j2, 'R47', mark('EV-003'));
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
      // 収容人員の内訳は従業員等(上段)・その他(㎡割)(下段)の欄へ。内訳の無い以前のデータは備考に合計
      const hasParts = t.staff !== undefined || t.other !== undefined;
      if (hasParts) {
        putFit(ws, `F${r}`, t.staff ?? 0, { horizontal: 'center' });
        putFit(ws, `F${r + 1}`, t.other ?? 0, { horizontal: 'center' });
      }
      const notes = [bName, !hasParts && t.capacity ? `収容人員 ${t.capacity}人` : ''].filter(Boolean).join('\n');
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
  addInspectionSheets(wb, c);
  addTenantSheets(wb, c);
}
