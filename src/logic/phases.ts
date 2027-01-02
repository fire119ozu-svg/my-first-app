/**
 * 事前チェック・現場チェック・適否判定の分け方(試験版:2027年1月2日、利用者の指示)。
 *
 * - 事前チェック:防火管理と届出(書類で確認するもの)。ただし火を使用する設備等の設置届・少量危険物・指定可燃物の届出は現場で確認する
 * - 現場チェック:それ以外(消防用設備等・避難施設・火気使用設備・危険物・防炎物品)を階ごとに見て、不備だけを入力する
 * - 適否判定:現場の記録(不備)を見ながら、項目ごとに適否を決める
 */
import { floorLabel } from './floors';
import type { CheckEntry, ChecklistItem, EquipmentRecord, FacilityType, FloorDefect } from '../types/inspection';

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

/** 不備の階と場所(例:「1階 事務室前」。場所が無ければ階だけ) */
function defectPlace(d: FloorDefect): string {
  return [d.floor ? floorLabel(d.floor) : '', (d.place ?? '').trim()].filter(Boolean).join(' ');
}

/** 不備を1行で、種類も含めて(例:「1階 事務室前:標識・表示(表示灯球切れ)」)。適否判定の画面・写真シートに使う */
export function defectLine(d: FloorDefect): string {
  const head = defectPlace(d);
  const memo = d.memo.trim();
  const body = d.kind ? d.kind + (memo ? `(${memo})` : '') : memo;
  if (!head) return body;
  return body ? `${head}:${body}` : head;
}

/** 項目のメモ(種類も含めて):現場の不備の行と、適否判定で書いたメモ(1行に1か所) */
export function entryNoteLines(entry: CheckEntry | undefined): string[] {
  return [...defectsOf(entry).map(defectLine).filter(Boolean), ...memoLines(entry)];
}

const memoLines = (entry: CheckEntry | undefined) =>
  (entry?.memo ?? '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * 指導事項(様式第5号)の「・場所」の行:階・場所と、自由記入の内容を括弧で(種類の言葉は書かない)。
 * 同じ階・同じ場所の不備は1行にまとめる(例:「1階 事務室前(表示灯球切れ、障害物)」。2027年1月2日、利用者の指示)。
 * その後に適否判定で書いたメモの行
 */
export function guidanceLines(entry: CheckEntry | undefined): string[] {
  const groups = new Map<string, string[]>();
  for (const d of defectsOf(entry)) {
    const head = defectPlace(d);
    const list = groups.get(head) ?? [];
    const memo = d.memo.trim();
    if (memo && !list.includes(memo)) list.push(memo);
    groups.set(head, list);
  }
  const lines = [...groups].map(([head, memos]) => {
    const body = memos.join('、');
    if (!head) return body;
    return body ? `${head}(${body})` : head;
  });
  return [...lines.filter(Boolean), ...memoLines(entry)];
}

/** 適否判定の候補:不備があれば「否」、無ければ「適」 */
export function suggestedResult(entry: CheckEntry | undefined): 'compliant' | 'nonCompliant' {
  return defectsOf(entry).length > 0 ? 'nonCompliant' : 'compliant';
}

/**
 * 現場チェックで設備等を記録する項目と、台帳裏の区分に書く名前(試験版:2027年1月2日、利用者の指示)。
 * 変電設備・発電設備(FU-005)は記録ごとにどちらかを選ぶ
 */
export const RECORD_ITEMS: Record<string, { name: string; facility?: FacilityType; quantity?: boolean }> = {
  'FU-001': { name: '厨房設備', facility: 'kitchen' },
  'FU-002': { name: 'ボイラー・給湯湯沸設備', facility: 'boiler' },
  'FU-003': { name: '炉', facility: 'furnace' },
  'FU-004': { name: '暖房機・ストーブ', facility: 'heater' },
  'FU-005': { name: '変電設備' },
  'FU-006': { name: '蓄電池設備', facility: 'storageBattery' },
  'HZ-001': { name: '少量危険物貯蔵取扱届', facility: 'smallQuantityHazmat', quantity: true },
  'HZ-002': { name: '指定可燃物貯蔵取扱届', facility: 'designatedCombustibles', quantity: true },
};

export const hasEquipmentRecords = (item: ChecklistItem) => item.id in RECORD_ITEMS;

/** 台帳裏の区分の名前 */
export function recordName(itemId: string, r: EquipmentRecord): string {
  if (itemId === 'FU-005') return r.facility === 'generator' ? '発電設備' : '変電設備';
  return RECORD_ITEMS[itemId]?.name ?? '';
}

export const NO_RECORDS: EquipmentRecord[] = [];
export const recordsOf = (entry: CheckEntry | undefined) => entry?.equipmentRecords ?? NO_RECORDS;
