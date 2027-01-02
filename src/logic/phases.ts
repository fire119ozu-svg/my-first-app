/**
 * 事前チェック・現場チェック・適否判定の分け方(試験版:2027年1月2日、利用者の指示)。
 *
 * - 事前チェック:防火管理と届出(書類で確認するもの)。ただし火を使用する設備等の設置届・少量危険物・指定可燃物の届出は現場で確認する
 * - 現場チェック:それ以外(消防用設備等・避難施設・火気使用設備・危険物・防炎物品)を階ごとに見て、不備だけを入力する
 * - 適否判定:現場の記録(不備)を見ながら、項目ごとに適否を決める
 */
import { floorLabel } from './floors';
import type { CheckEntry, ChecklistItem, FloorDefect } from '../types/inspection';

/** 届出のうち現場で確認するもの(火を使用する設備等の設置届・少量危険物・指定可燃物) */
const FIELD_NOTIFICATIONS = ['NT-002', 'NT-003', 'NT-004'];

/** 事前チェック(書類で確認する項目)か */
export function isPreCheck(item: ChecklistItem): boolean {
  if (FIELD_NOTIFICATIONS.includes(item.id)) return false;
  return item.category === 'fireManagement' || item.category === 'notification';
}

/** 現場チェックで、階ではなく棟全体で入力する項目(届出) */
export function isWholeBuilding(item: ChecklistItem): boolean {
  return FIELD_NOTIFICATIONS.includes(item.id);
}

/** 不備の選択肢(項目の分類ごと)。選ばずにメモだけでもよい */
export function defectKinds(item: ChecklistItem): string[] {
  if (isWholeBuilding(item)) return ['届出なし', '届出内容と相違'];
  switch (item.category) {
    case 'equipment':
      return ['未設置', '未警戒', '破損・故障', '障害物', '標識・表示', '点検不備'];
    case 'evacuation':
      return ['物件存置', '閉鎖障害', '施錠', '表示'];
    case 'fireUse':
      return ['離隔距離', '管理不備', '表示'];
    case 'hazmat':
      return ['数量超過', '管理不備', '表示'];
    case 'flameRetardant':
      return ['防炎表示なし'];
    default:
      return [];
  }
}

export const NO_DEFECTS: FloorDefect[] = [];

export function defectsOf(entry: CheckEntry | undefined): FloorDefect[] {
  return entry?.floorDefects ?? NO_DEFECTS;
}

/** 不備を1行で(例:「２階 未設置(電気室)」)。指導事項の「・場所」・チェックリストのメモに使う */
export function defectLine(d: FloorDefect): string {
  const head = [d.floor ? floorLabel(d.floor) : '', d.kind].filter(Boolean).join(' ');
  const memo = d.memo.trim();
  if (!head) return memo;
  return memo ? `${head}(${memo})` : head;
}

/** 項目のメモ:現場の不備の行と、適否判定で書いたメモ(1行に1か所) */
export function entryNoteLines(entry: CheckEntry | undefined): string[] {
  const memo = (entry?.memo ?? '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
  return [...defectsOf(entry).map(defectLine).filter(Boolean), ...memo];
}

/** 適否判定の候補:不備があれば「否」、無ければ「適」 */
export function suggestedResult(entry: CheckEntry | undefined): 'compliant' | 'nonCompliant' {
  return defectsOf(entry).length > 0 ? 'nonCompliant' : 'compliant';
}
