/**
 * チェック項目抽出ロジック
 *
 * 対象物情報(BuildingInfo)に対して各チェック項目の適用条件を評価し、
 * 確認すべき項目を抽出する。純粋関数のみで構成し、UI・保存処理から独立させる。
 */
import { CATEGORY_ORDER, CHECKLIST_ITEMS } from '../data/checklistItems';
import { getUsageInfo } from '../data/usageCategories';
import { requiredOnFloor, type SiteContext } from './floorRequirements';
import { floorKeys } from './floors';
import type {
  ApplicabilityCondition,
  BuildingInfo,
  CheckCategory,
  ChecklistItem,
  UsageCategory,
} from '../types/inspection';

const COMPOSITE_USAGES: UsageCategory[] = ['16イ', '16ロ'];

export function isCompositeUsage(usage: UsageCategory): boolean {
  return COMPOSITE_USAGES.includes(usage);
}

/**
 * 判定に用いる用途の集合。
 * 複合用途(16項)の場合は、含まれる各用途の部分にも基準が適用されるため、
 * 主用途に加えて構成用途も対象とする(過大抽出側に倒す)。
 */
export function effectiveUsages(building: BuildingInfo): UsageCategory[] {
  if (!isCompositeUsage(building.usage)) return [building.usage];
  return [building.usage, ...building.subUsages.filter((u) => u !== building.usage)];
}

/** 屋内消火栓設備の基準面積の倍率(令第11条第2項) */
export function structureMultiplier(building: Pick<BuildingInfo, 'structure'>): number {
  return building.structure === 'fireResistantFinish' ? 3 : building.structure === 'fireResistant' ? 2 : 1;
}

/** 入力された地階の床面積(現在の地下階数の範囲のみ) */
function basementAreas(building: BuildingInfo): number[] {
  return Object.entries(building.floorAreas ?? {})
    .filter(([f]) => /^B\d+$/.test(f) && Number(f.slice(1)) <= building.floorsBelow)
    .map(([, v]) => v);
}

/** 特定防火対象物か(16項は構成用途に特定用途を含めば16イ=特定) */
export function isSpecifiedBuilding(building: BuildingInfo): boolean {
  return effectiveUsages(building).some((u) => getUsageInfo(u).isSpecified);
}

export function evaluateCondition(cond: ApplicabilityCondition, building: BuildingInfo, site: SiteContext = {}): boolean {
  switch (cond.type) {
    case 'always':
      return true;
    case 'usage': {
      const usages = effectiveUsages(building);
      return cond.in.some((u) => usages.includes(u));
    }
    case 'specified':
      return isSpecifiedBuilding(building);
    case 'totalFloorArea':
      return building.totalFloorArea >= cond.gte;
    case 'hydrantArea':
      return building.totalFloorArea >= cond.gte * structureMultiplier(building);
    case 'capacity':
      return building.capacity >= cond.gte;
    case 'floorsAbove':
      return building.floorsAbove >= cond.gte;
    case 'floorsBelow':
      return building.floorsBelow >= cond.gte;
    case 'basementArea':
      return basementAreas(building).reduce((a, b) => a + b, 0) >= cond.gte;
    case 'basementFloorArea':
      return basementAreas(building).some((v) => v >= cond.gte);
    case 'flag':
      return building[cond.flag];
    case 'hasEquipment':
      return building.installedEquipment.includes(cond.equipment);
    case 'hasFacility':
      return building.facilities.includes(cond.facility);
    case 'floorRequired': {
      const hasFloorCapacity = Object.values(building.floorCapacities ?? {}).some((v) => v > 0);
      if (cond.fallback && !hasFloorCapacity) return evaluateCondition(cond.fallback, building, site);
      return floorKeys(building).some((f) => requiredOnFloor(building, cond.equipment, f, site));
    }
    case 'and':
      return cond.conditions.every((c) => evaluateCondition(c, building, site));
    case 'or':
      return cond.conditions.some((c) => evaluateCondition(c, building, site));
    case 'not':
      return !evaluateCondition(cond.condition, building, site);
    default: {
      const unreachable: never = cond;
      throw new Error(`Unknown condition: ${JSON.stringify(unreachable)}`);
    }
  }
}

/** カテゴリ順 → マスタ内の順に並べ替える */
export function sortChecklistItems(items: ChecklistItem[]): ChecklistItem[] {
  const catOrder = new Map(CATEGORY_ORDER.map((c, i) => [c, i]));
  const masterOrder = new Map(CHECKLIST_ITEMS.map((item, i) => [item.id, i]));
  return [...items].sort(
    (a, b) =>
      (catOrder.get(a.category) ?? 99) - (catOrder.get(b.category) ?? 99) ||
      (masterOrder.get(a.id) ?? 0) - (masterOrder.get(b.id) ?? 0),
  );
}

/** 対象物に適用されるチェック項目を、カテゴリ順・マスタ順で返す */
export function extractChecklistItems(
  building: BuildingInfo,
  items: ChecklistItem[] = CHECKLIST_ITEMS,
  site: SiteContext = {},
): ChecklistItem[] {
  return sortChecklistItems(items.filter((item) => evaluateCondition(item.condition, building, site)));
}

/** カテゴリごとにグループ化(現場画面・プレビュー表示用) */
export function groupByCategory(
  items: ChecklistItem[],
): { category: CheckCategory; items: ChecklistItem[] }[] {
  return CATEGORY_ORDER.map((category) => ({
    category,
    items: items.filter((i) => i.category === category),
  })).filter((g) => g.items.length > 0);
}
