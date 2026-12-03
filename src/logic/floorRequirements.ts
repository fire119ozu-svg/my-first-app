/**
 * 階ごとの消防用設備等の設置基準(防火対象物台帳の棟別「設置基準及び現状」に使う。利用者の指示:2026年12月3日)。
 *
 * 設置基準を「棟全体にかかるもの(用途・延べ面積・収容人員)」と「その階にかかるもの(地階・無窓階・3階以上・11階以上、
 * その階の床面積・収容人員)」に分けて判定する。主要な基準を簡略化したもので、免除・緩和の特例や
 * 「下階に特定用途がある場合」などの細かい規定は含まない(結果は査察員が確認する前提)。
 *
 * 階の床面積・収容人員が未入力の階は、その階にかかる基準を判定しない(棟全体の基準のみ)。
 * 無窓階は有効開口部の記録の判定(無窓階)がある階のみ。
 */
import type { BuildingInfo, FireEquipmentType, FloorKey, UsageCategory } from '../types/inspection';
import { getUsageInfo } from '../data/usageCategories';
import { effectiveUsages, isSpecifiedBuilding, structureMultiplier } from './extractChecklist';
import { judgeRecord } from './openings';

// ---------------------------------------------------------------------------
// 用途グループ
// ---------------------------------------------------------------------------

const U1: UsageCategory[] = ['1イ', '1ロ'];
const U2: UsageCategory[] = ['2イ', '2ロ', '2ハ', '2ニ'];
const U3: UsageCategory[] = ['3イ', '3ロ'];
const U5: UsageCategory[] = ['5イ', '5ロ'];
const U6: UsageCategory[] = ['6イ(1)', '6イ(2)', '6イ(3)', '6イ(4)', '6ロ', '6ハ', '6ニ'];
const U9: UsageCategory[] = ['9イ', '9ロ'];
const U12: UsageCategory[] = ['12イ', '12ロ'];
const U13: UsageCategory[] = ['13イ', '13ロ'];

// ---------------------------------------------------------------------------
// 階の情報
// ---------------------------------------------------------------------------

interface FloorInfo {
  basement: boolean;
  /** 地上階の階数(地階は0) */
  n: number;
  /** 有効開口部の記録で無窓階と判定された階 */
  windowless: boolean;
  /** その階の床面積(未入力は0) */
  area: number;
  /** その階の収容人員(未入力は0) */
  capacity: number;
  /** その階の用途(16項はその階のテナントの用途。テナントが無ければ棟の構成用途) */
  usages: UsageCategory[];
}

function floorInfo(b: BuildingInfo, floor: FloorKey): FloorInfo {
  const basement = floor.startsWith('B');
  const rec = b.openingRecords.find((r) => r.floor === floor);
  const tenantUsages = [
    ...new Set(b.tenants.filter((t) => t.floor === floor && t.usage).map((t) => t.usage as UsageCategory)),
  ];
  return {
    basement,
    n: basement ? 0 : Number(floor) || 0,
    windowless: !basement && !!rec && judgeRecord(rec).result === 'windowless',
    area: b.floorAreas[floor] ?? 0,
    capacity: b.floorCapacities[floor] ?? 0,
    usages: b.usage.startsWith('16') && tenantUsages.length ? tenantUsages : effectiveUsages(b),
  };
}

const inUsage = (usages: UsageCategory[], list: UsageCategory[]) => usages.some((u) => list.includes(u));

// ---------------------------------------------------------------------------
// 設備ごとの基準
// ---------------------------------------------------------------------------

/** 設置する場所が決まっている設備(その階以外には「要」も「任」も書かない) */
export function floorApplies(eq: FireEquipmentType, floor: FloorKey): boolean {
  const basement = floor.startsWith('B');
  const n = basement ? 0 : Number(floor);
  switch (eq) {
    case 'connectedSprinkler':
    case 'gasLeakAlarm':
      return basement; // 地階
    case 'standpipe':
      return n >= 3; // 放水口は3階以上
    case 'emergencyOutlet':
      return n >= 11;
    case 'evacuationDevice':
      return basement || (n >= 2 && n <= 10); // 避難階(1階)・11階以上は不要
    case 'specialExtinguishing':
      return false; // 設置する部分(駐車場・電気室等)が入力項目に無いので階の欄には書かない(備考に書く)
    case 'fireDeptNotification':
    case 'outdoorHydrant':
    case 'fireWater':
    case 'leakageAlarm':
      return n === 1; // 階ごとの設備ではないので1階の欄に
    default:
      return true;
  }
}

/** 屋内消火栓設備:地階・無窓階・4階以上の階の基準面積(令第11条第1項第6号) */
function hydrantFloorBase(usages: UsageCategory[]): number | null {
  if (inUsage(usages, U1)) return 100;
  if (inUsage(usages, [...U2, ...U3, '4', ...U5, ...U6, ...U9, '10', ...U12, '14'])) return 150;
  if (inUsage(usages, ['11', '15'])) return 200;
  return null;
}

/** 避難器具:その階の収容人員の基準(令第25条。12項・15項は3階以上と地階のみ) */
function evacuationThreshold(usages: UsageCategory[], f: FloorInfo): number | null {
  const list: number[] = [];
  if (inUsage(usages, U6)) list.push(20);
  if (inUsage(usages, U5)) list.push(30);
  if (inUsage(usages, [...U1, ...U2, ...U3, '4', '7', '8', ...U9, '10', '11'])) list.push(50);
  if (inUsage(usages, [...U12, '15']) && (f.basement || f.n >= 3)) list.push(150);
  return list.length ? Math.min(...list) : null;
}

/** 棟の外(敷地)の情報。設置基準のうち敷地面積で決まるもの(消防用水)に使う */
export interface SiteContext {
  /** 敷地面積(㎡。未入力は undefined) */
  siteArea?: number;
}

/**
 * 消防用水:敷地面積20000㎡以上で、1階・2階の床面積の合計が基準以上(令第27条第1項第1号)。
 * 基準は耐火建築物15000㎡、準耐火建築物10000㎡、その他5000㎡。構造の区分からは耐火か準耐火か分からない場合があるため、
 * 「耐火構造・内装難燃」のみ15000㎡、「耐火構造/準耐火構造・内装難燃」は10000㎡、未選択・その他は5000㎡(抽出が増える方向)。
 * 1・2階の床面積が未入力の場合は、地上2階以下なら延べ面積で判定し、3階以上なら判定しない。
 * 同一敷地内の複数の建築物の合算(同条第2項)は含まない
 */
export function largeSiteFireWater(b: BuildingInfo, site: SiteContext = {}): boolean {
  if (!site.siteArea || site.siteArea < 20000) return false;
  const a1 = b.floorAreas['1'];
  const a2 = b.floorAreas['2'];
  let lower: number | null = null;
  if (a1 !== undefined || a2 !== undefined) lower = (a1 ?? 0) + (a2 ?? 0);
  else if (b.floorsAbove <= 2) lower = b.totalFloorArea;
  if (lower === null) return false;
  const base = b.structure === 'fireResistantFinish' ? 15000 : b.structure === 'fireResistant' ? 10000 : 5000;
  return lower >= base;
}

/** その階に設置義務があるか */
export function requiredOnFloor(b: BuildingInfo, eq: FireEquipmentType, floor: FloorKey, site: SiteContext = {}): boolean {
  if (!floorApplies(eq, floor)) return false;
  const f = floorInfo(b, floor);
  const all = effectiveUsages(b);
  const total = b.totalFloorArea;
  const specified = isSpecifiedBuilding(b);
  const basementTotal = Object.entries(b.floorAreas)
    .filter(([k]) => k.startsWith('B'))
    .reduce((s, [, v]) => s + v, 0);
  const lowerFloor = f.basement || f.windowless;

  switch (eq) {
    case 'extinguisher': {
      // 令第10条
      const whole =
        inUsage(all, ['1イ', ...U2, '6イ(1)', '6イ(2)', '6イ(3)', '6ロ', '16の2', '16の3', '17', '20']) ||
        (inUsage(all, U3) && b.facilities.some((x) => x === 'kitchen' || x === 'furnace' || x === 'heater')) ||
        (inUsage(all, ['1ロ', ...U3, '4', ...U5, '6イ(4)', '6ハ', '6ニ', ...U9, ...U12, ...U13, '14', '16イ', '16ロ']) && total >= 150) ||
        (inUsage(all, ['7', '8', '10', '11', '15']) && total >= 300);
      return whole || ((lowerFloor || f.n >= 3) && f.area >= 50);
    }
    case 'indoorHydrant': {
      // 令第11条
      const m = structureMultiplier(b);
      const whole =
        (inUsage(all, U1) && total >= 500 * m) ||
        (inUsage(all, [...U2, ...U3, '4', ...U5, ...U6, ...U9, '10', ...U12, '14']) && total >= 700 * m) ||
        (inUsage(all, ['11', '15']) && total >= 1000 * m) ||
        (inUsage(all, ['16の2']) && total >= 150);
      const base = hydrantFloorBase(f.usages);
      return whole || ((lowerFloor || f.n >= 4) && base !== null && f.area >= base * m);
    }
    case 'sprinkler': {
      // 令第12条
      const whole =
        inUsage(all, ['6イ(1)', '6イ(2)', '6ロ']) ||
        (inUsage(all, ['4', '6イ(1)', '6イ(2)', '6イ(3)']) && total >= 3000) ||
        (inUsage(all, [...U1, ...U2, ...U3, '5イ', ...U6, '9イ']) && total >= 6000 && b.floorsAbove >= 2) ||
        (inUsage(all, ['16の2']) && total >= 1000);
      const floorSpecified = f.usages.some((u) => getUsageInfo(u).isSpecified);
      return (
        whole ||
        (b.floorsAbove >= 11 && f.n >= 11) ||
        (floorSpecified && lowerFloor && f.area >= 1000) ||
        (floorSpecified && f.n >= 4 && f.n <= 10 && f.area >= (inUsage(f.usages, [...U2, ...U3]) ? 1000 : 1500))
      );
    }
    case 'autoFireAlarm': {
      // 令第21条
      const whole =
        inUsage(all, ['2ニ', '5イ', '6イ(1)', '6イ(2)', '6イ(3)', '6ロ', '13ロ', '17']) ||
        (inUsage(all, ['9イ']) && total >= 200) ||
        (inUsage(all, [...U1, '2イ', '2ロ', '2ハ', ...U3, '4', '6イ(4)', '6ハ', '6ニ', '16イ', '16の2']) && total >= 300) ||
        (inUsage(all, ['5ロ', '7', '8', '9ロ', '10', ...U12, '13イ', '14']) && total >= 500) ||
        (inUsage(all, ['11', '15']) && total >= 1000) ||
        b.isSingleStaircase;
      return (
        whole ||
        f.n >= 11 ||
        ((lowerFloor || f.n >= 3) && f.area >= 300) ||
        (lowerFloor && inUsage(f.usages, [...U2, ...U3]) && f.area >= 100)
      );
    }
    case 'emergencyAlarm':
      // 令第24条
      return b.capacity >= 50 || b.floorsAbove >= 11 || b.floorsBelow >= 3 || (lowerFloor && f.capacity >= 20);
    case 'fireDeptNotification':
      // 令第23条
      return (
        inUsage(all, ['6イ(1)', '6イ(2)', '6ロ', '16の2', '16の3']) ||
        (inUsage(all, [...U1, ...U2, '4', '5イ', '6イ(3)', '6イ(4)', '6ハ', '6ニ', '12イ', '17']) && total >= 500) ||
        total >= 1000
      );
    case 'evacuationDevice': {
      // 令第25条(その階の収容人員で判定)
      if (b.isSingleStaircase && f.n >= 3 && f.capacity >= 10) return true;
      const t = evacuationThreshold(f.usages, f);
      return t !== null && f.capacity >= t;
    }
    case 'guideLight':
      // 令第26条
      return (
        inUsage(all, [...U1, ...U2, ...U3, '4', '5イ', ...U6, '9イ', '16イ', '16の2', '16の3']) ||
        lowerFloor ||
        f.n >= 11
      );
    case 'smokeExhaust':
      // 令第28条
      return (
        (inUsage(all, ['16の2']) && total >= 1000) ||
        (inUsage(f.usages, [...U2, '4', '10', ...U13]) && lowerFloor && f.area >= 1000)
      );
    case 'connectedSprinkler':
      // 令第28条の2
      return (inUsage(all, ['16の2']) && total >= 700) || basementTotal >= 700;
    case 'standpipe':
      // 令第29条
      return b.floorsAbove >= 7 || (b.floorsAbove >= 5 && total >= 6000) || (inUsage(all, ['16の2']) && total >= 1000);
    case 'emergencyOutlet':
      // 令第29条の2
      return b.floorsAbove >= 11 || (inUsage(all, ['16の2']) && total >= 1000);
    case 'fireWater':
      // 令第27条
      return (b.isHighRise && total >= 25000) || largeSiteFireWater(b, site);
    case 'gasLeakAlarm':
      // 令第21条の2
      return (inUsage(all, ['16の2', '16の3']) && total >= 1000) || (specified && basementTotal >= 1000);
    case 'outdoorHydrant':
    case 'leakageAlarm':
    case 'specialExtinguishing':
      // 入力項目に無い基準(1・2階の床面積の合計、建物の構造、部分の用途等)で決まるため判定しない
      return false;
  }
}

/**
 * 棟別の「設置基準及び現状」の記号。
 * 基準:設置義務あり=「要」、義務は無いが設置済み=「任」(任意設置)。現状:設置済み=「有」(未設置は査察員が記入)
 */
export function floorEquipmentMark(
  b: BuildingInfo,
  eq: FireEquipmentType,
  floor: FloorKey,
  site: SiteContext = {},
): { standard: '要' | '任'; current: '有' | '' } | null {
  if (!floorApplies(eq, floor)) return null;
  const installed = b.installedEquipment.includes(eq);
  if (requiredOnFloor(b, eq, floor, site)) return { standard: '要', current: installed ? '有' : '' };
  if (installed) return { standard: '任', current: '有' };
  return null;
}
