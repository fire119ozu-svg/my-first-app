/**
 * 指導事項(様式第5号)に記載する標準の指導文。チェック項目ごとに1つ。
 * 判定「否」の項目について、この文の後に現場で記録したメモ(指摘箇所など)を括弧書きで添える。
 *
 * 文は高知市消防局の指示文例を基本とする(根拠法令は様式第5号の見出し行に記載するため、文末の括弧書きは省く)。
 * 例文集と同じく、状況によって文を使い分ける:
 * - 消防用設備等:設置済みなら「〜は、…適合するよう改修整備すること。」、未設置なら「〜を…設置すること。」
 * - 点検報告:特定防火対象物は「1年に1回」、それ以外は「3年に1回」
 * 実際の指導内容に合わせて、必要に応じて出力後のExcelで修正すること。
 */
import { isSpecifiedBuilding } from '../logic/extractChecklist';
import type { BuildingInfo, FireEquipmentType } from '../types/inspection';

/** 固定の文、または棟の状況によって文を選ぶ関数 */
export type Instruction = string | ((b: BuildingInfo) => string);

/** 消防用設備等:設置済みなら改修整備、未設置なら設置の指示 */
const equipment =
  (eq: FireEquipmentType, notInstalled: string, installed: string): Instruction =>
  (b) =>
    b.installedEquipment.includes(eq) ? installed : notInstalled;

/** 特定防火対象物かどうかで文を選ぶ */
const bySpecified =
  (specified: string, other: string): Instruction =>
  (b) =>
    isSpecifiedBuilding(b) ? specified : other;

const STD = '消防法令に定める技術上の基準により設置すること。';
const REPAIR = '消防法令に定める技術上の基準に適合するよう改修整備すること。';
const KOCHI_REPAIR = '高知市火災予防条例の基準に適合するよう改修整備すること。';

export const INSTRUCTIONS: Record<string, Instruction> = {
  // 防火管理
  'FM-001': '政令で定める資格を有する管理的、監督的な地位にある者を防火管理者に選任し、所轄の消防署長に届け出ること。',
  'FM-002': '防火管理者は消防計画を作成し、所轄の消防署長に届け出ること。',
  'FM-003': '防火管理者は、消防計画に基づいて消火、通報及び避難の訓練を定期的に実施すること。',
  'FM-004':
    '所有者及び各テナントの管理権原者で共同防火管理協議会を組織し、統括防火管理者の選任、建物全体の消防計画等、総務省令で定める防火管理上必要な事項を協議して定め所轄の消防署長に届け出ること。',
  'FM-005': '防火対象物点検資格者に防火対象物の点検をさせ、その結果を所轄の消防署長に報告すること。',

  // 届出・報告
  'NT-001': '防火対象物の使用開始の届け出を所轄の消防署長にすること。',
  'NT-002': '火を使用する設備等は、設置した旨を所轄の消防署長に届け出ること。',
  'NT-003': '指定数量の５分の１以上指定数量未満の危険物を貯蔵・取扱っている旨を所轄の消防署長に届け出ること。',
  'NT-004': '指定可燃物等を貯蔵・取扱っている旨を所轄の消防署長に届け出ること。',
  'NT-005': bySpecified(
    '消防用設備等は、消防法令で定める点検を定期的に実施し、その結果を維持台帳に記録するとともに、１年に１回所轄の消防署長に報告すること。',
    '消防用設備等は、消防法令で定める点検を定期的に実施し、その結果を維持台帳に記録するとともに、３年に１回所轄の消防署長に報告すること。',
  ),
  'NT-006': bySpecified(
    '消防用設備等は、消防法令で定める点検を定期的に点検資格を有するものに点検させ、その結果を維持台帳に記録するとともに、１年に１回所轄の消防署長に報告すること。',
    '消防用設備等は、消防法令で定める点検を定期的に点検資格を有するものに点検させ、その結果を維持台帳に記録するとともに、３年に１回所轄の消防署長に報告すること。',
  ),

  // 消防用設備等
  'EQ-001': equipment('extinguisher', `建物火災に適応する消火器具を${STD}`, `消火器は、${REPAIR}`),
  'EQ-002': equipment('indoorHydrant', `屋内消火栓設備を${STD}`, `屋内消火栓設備は、${REPAIR}`),
  'EQ-003': equipment('sprinkler', `スプリンクラー設備を${STD}`, `スプリンクラー設備は、${REPAIR}`),
  'EQ-016': equipment(
    'specialExtinguishing',
    `水噴霧消火設備等(水噴霧消火設備、泡消火設備、不活性ガス消火設備、ハロゲン化物消火設備又は粉末消火設備のうちいずれか)を${STD}`,
    `水噴霧消火設備等は、${REPAIR}`,
  ),
  'EQ-004': equipment('autoFireAlarm', `自動火災報知設備を${STD}`, `自動火災報知設備は、${REPAIR}`),
  'EQ-005': equipment('fireDeptNotification', `火災通報装置を${STD}`, `火災通報装置は、${REPAIR}`),
  'EQ-006': equipment('emergencyAlarm', `非常警報設備を${STD}`, `非常警報設備は、${REPAIR}`),
  'EQ-007': equipment('evacuationDevice', `避難器具を${STD}`, `避難器具は、${REPAIR}`),
  'EQ-008': equipment('guideLight', `避難口誘導灯及び通路誘導灯を${STD}`, `誘導灯は、${REPAIR}`),
  'EQ-009': equipment('leakageAlarm', `漏電火災警報器を${STD}`, `漏電火災警報器は、${REPAIR}`),
  'EQ-010': equipment('standpipe', `連結送水管を${STD}`, `連結送水管は、${REPAIR}`),
  'EQ-015': equipment('connectedSprinkler', `連結散水設備を${STD}`, `連結散水設備は、${REPAIR}`),
  'EQ-011': equipment('emergencyOutlet', `非常コンセント設備を${STD}`, `非常コンセント設備は、${REPAIR}`),
  'EQ-012': equipment('smokeExhaust', `排煙設備を${STD}`, `排煙設備は、${REPAIR}`),
  'EQ-013': equipment('outdoorHydrant', `屋外消火栓設備を${STD}`, `屋外消火栓設備は、${REPAIR}`),
  'EQ-017': equipment('fireWater', `消防用水を${STD}`, `消防用水は、${REPAIR}`),
  'EQ-014': equipment('gasLeakAlarm', `ガス漏れ火災警報設備を${STD}`, `ガス漏れ火災警報設備は、${REPAIR}`),

  // 避難施設の管理
  'EV-001': '避難のために使用する施設には、避難の支障となる物件を置かないこと。',
  'EV-002': '防火戸の閉鎖に支障となる物件を置かないこと。また、防火設備に接近して、可燃物を置かないこと。',
  'EV-003': '避難口に設ける戸を施錠するときは、屋内からかぎ等を用いることなく容易に解錠できるようにすること。',
  'EV-004': '客席及び避難通路は、高知市火災予防条例の技術上の基準に適合するよう維持管理すること。',

  // 火気使用設備
  'FU-001': `厨房設備は、${KOCHI_REPAIR}`,
  'FU-002': `ボイラー及び給湯湯沸設備は、${KOCHI_REPAIR}`,
  'FU-003': `炉は、${KOCHI_REPAIR}`,
  'FU-004': 'ストーブ等の暖房器具は、建築物等及び可燃性の物品から火災予防上安全な距離を保つこと。',
  'FU-005': `変電設備及び発電設備は、${KOCHI_REPAIR}`,
  'FU-006': `蓄電池設備は、${KOCHI_REPAIR}`,
  'FU-007':
    '消防長が指定する場所において、喫煙し、裸火を使用し、又は危険物品を持ち込まないこと。また、その見やすい場所に「禁煙」「火気厳禁」「危険物品持込厳禁」と表示した標識を掲出すること。',

  // 危険物・指定可燃物
  'HZ-001': '指定数量未満の危険物を貯蔵・取扱う場所は、高知市火災予防条例の基準に適合させること。',
  'HZ-002': '指定可燃物を貯蔵・取扱う場所は、高知市火災予防条例の基準に適合させること。',

  // 防炎
  'FR-001': 'カーテン・じゅうたん等の防炎対象物品は、防炎性能を有し、かつ、防炎表示が付されたものとすること。',
};

/** 棟の状況に応じた標準の指導文 */
export function instructionFor(itemId: string, building: BuildingInfo): string {
  const x = INSTRUCTIONS[itemId];
  if (x === undefined) return '';
  return typeof x === 'string' ? x : x(building);
}
