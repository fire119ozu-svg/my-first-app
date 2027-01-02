/**
 * 消防立入検査チェックリスト作成ツール 型定義
 *
 * データはすべて端末内(IndexedDB)にのみ保存し、外部へ送信しない前提で設計している。
 */

// ---------------------------------------------------------------------------
// 防火対象物の用途区分(消防法施行令 別表第一)
// ---------------------------------------------------------------------------

/** 令別表第一の項。6項イは(1)〜(4)まで区別する(設置基準が異なるため)。 */
export type UsageCategory =
  | '1イ' | '1ロ'
  | '2イ' | '2ロ' | '2ハ' | '2ニ'
  | '3イ' | '3ロ'
  | '4'
  | '5イ' | '5ロ'
  | '6イ(1)' | '6イ(2)' | '6イ(3)' | '6イ(4)'
  | '6ロ' | '6ハ' | '6ニ'
  | '7' | '8'
  | '9イ' | '9ロ'
  | '10' | '11' | '12イ' | '12ロ' | '13イ' | '13ロ' | '14' | '15'
  | '16イ' | '16ロ' | '16の2' | '16の3'
  | '17' | '18' | '19' | '20';

export interface UsageCategoryInfo {
  code: UsageCategory;
  /** 用途の概要(フォームの選択肢表示用) */
  label: string;
  /** 特定防火対象物か(令別表第一のうち不特定多数・要配慮者が利用する用途) */
  isSpecified: boolean;
}

// ---------------------------------------------------------------------------
// 消防用設備等・届出・付帯設備
// ---------------------------------------------------------------------------

/** 消防用設備等の種別(法第17条、令第7条) */
export type FireEquipmentType =
  | 'extinguisher'            // 消火器・簡易消火用具
  | 'indoorHydrant'           // 屋内消火栓設備
  | 'sprinkler'               // スプリンクラー設備
  | 'specialExtinguishing'    // 水噴霧・泡・不活性ガス等消火設備
  | 'outdoorHydrant'          // 屋外消火栓設備
  | 'autoFireAlarm'           // 自動火災報知設備
  | 'gasLeakAlarm'            // ガス漏れ火災警報設備
  | 'leakageAlarm'            // 漏電火災警報器
  | 'fireDeptNotification'    // 消防機関へ通報する火災報知設備
  | 'emergencyAlarm'          // 非常警報器具・非常警報設備(非常ベル・放送設備等)
  | 'evacuationDevice'        // 避難器具
  | 'guideLight'              // 誘導灯・誘導標識
  | 'fireWater'               // 消防用水
  | 'smokeExhaust'            // 排煙設備
  | 'connectedSprinkler'      // 連結散水設備
  | 'standpipe'               // 連結送水管
  | 'emergencyOutlet';        // 非常コンセント設備

/** 各種届出・報告の種別 */
export type NotificationType =
  | 'fireManagerAppointment'      // 防火管理者選任(解任)届出(法第8条第2項)
  | 'firePreventionPlan'          // 消防計画作成(変更)届出(規則第3条)
  | 'generalFireManager'          // 統括防火管理者選任届出(法第8条の2第4項)
  | 'equipmentInspectionReport'   // 消防用設備等点検結果報告(法第17条の3の3)
  | 'buildingInspectionReport'    // 防火対象物定期点検報告(法第8条の2の2)
  | 'useStartNotice'              // 防火対象物使用開始届出(高知市火災予防条例)
  | 'fireEquipmentNotice'         // 火を使用する設備等の設置届出(高知市火災予防条例)
  | 'smallHazmatNotice'           // 少量危険物貯蔵取扱届出(高知市火災予防条例)
  | 'designatedCombustiblesNotice'; // 指定可燃物貯蔵取扱届出(高知市火災予防条例)

/** 届出の提出状況 */
export type NotificationStatus = 'submitted' | 'notSubmitted' | 'notRequired' | 'unknown';

/**
 * 火気使用設備・危険物等の有無。条例に基づく項目の抽出に使う。
 */
export type FacilityType =
  | 'kitchen'                 // 厨房設備
  | 'boiler'                  // ボイラー・給湯湯沸設備等
  | 'furnace'                 // 炉
  | 'heater'                  // 温風暖房機・ストーブ等
  | 'substation'              // 変電設備
  | 'generator'               // 発電設備
  | 'storageBattery'          // 蓄電池設備
  | 'smallQuantityHazmat'     // 少量危険物(指定数量の1/5以上〜指定数量未満)
  | 'designatedCombustibles'; // 指定可燃物

// ---------------------------------------------------------------------------
// 対象物情報
// ---------------------------------------------------------------------------

/** 増改築の状況 */
export interface RenovationInfo {
  /** 有無(未選択は null) */
  status: 'yes' | 'no' | null;
  /** 場所(例:3階東側) */
  location: string;
  /** 増築面積(㎡) */
  area?: number;
  /** 増改築時期(例:令和5年3月) */
  period: string;
  /** 写真(有無に関わらず添付可)。画像本体は PhotoRecord */
  photoIds: string[];
  /** 写真ID → コメント */
  photoCaptions: Record<string, string>;
}

/** 関係者の役職・氏名 */
export interface PersonInfo {
  /** 社名・所属(例:○○株式会社、○○株式会社 総務部) */
  org?: string;
  /** 役職(例:代表取締役、店長、防火管理者) */
  title: string;
  name: string;
}

/** 査察員の所属と問い合わせ先(査察結果通知書・改善計画書に記載) */
export interface OfficeInfo {
  /** 所属(例:高知市中央消防署庶務予防係) */
  department: string;
  /** 問い合わせ先の電話番号 */
  phone: string;
}

/** 対象物(敷地)全体の情報。棟が複数あっても1つ */
export interface SiteInfo {
  /** 対象物名称 */
  name: string;
  /** 所在地 */
  address: string;
  /** 敷地面積(㎡。未入力は undefined) */
  siteArea?: number;
  /** 代表者(所有者・管理者・占有者等の代表) */
  representative?: PersonInfo;
  /** 立会者 */
  witness?: PersonInfo;
  /** 相手方の電話番号(台帳表の所有者の「TEL」に書く) */
  phone?: string;
  /** 緊急連絡先の電話番号(台帳表の「夜間等連絡氏名・TEL」に書く) */
  emergencyPhone?: string;
  /** 緊急連絡先の氏名(台帳表の「夜間等連絡氏名・TEL」に書く) */
  emergencyName?: string;
  /** 台帳表の敷地番号(署所-項-地区-番号。試験版:2027年1月2日、利用者の指示) */
  siteNumber?: SiteNumber;
  /** 用途地域(台帳表の「用途地域」の欄に書く) */
  zoning?: string;
  /** 防火地域(台帳表の「防火・準防火・その他」の選んだものを丸で囲む) */
  fireZone?: FireZone;
}

/** 台帳表の敷地番号(それぞれ番号のみ。未入力は '') */
export interface SiteNumber {
  /** 署所(例:60) */
  office: string;
  /** 項(例:032、061(1)) */
  usage: string;
  /** 地区(例:01) */
  district: string;
  /** 番号(3桁。例:012) */
  number: string;
}

export type FireZone = 'fire' | 'quasiFire' | 'other';

/** 複合用途(16項)のテナント */
export interface Tenant {
  id: string;
  name: string;
  /** 用途の項(未選択は空文字) */
  usage: UsageCategory | '';
  /** 入居階(未選択は空文字)。複数階に入るテナントは階ごとに1行 */
  floor: FloorKey | '';
  /** 床面積(㎡) */
  area?: number;
  /** 収容人員(従業者等とその他の合計。内訳が無い以前のデータは合計のみ) */
  capacity?: number;
  /** 収容人員の内訳:従業者等(人) */
  staff?: number;
  /** 収容人員の内訳:その他(床面積による算定=㎡割、客席・利用者など)(人) */
  other?: number;
}

/** 収容人員の内訳(従業者等・その他(㎡割))。片方だけの入力もある */
export interface CapacityParts {
  staff?: number;
  other?: number;
}

/**
 * 棟ごとの情報。消防法令上は原則として棟ごとに防火対象物となるため、
 * 用途・規模・設備等とチェック項目の抽出は棟単位で行う。
 */
export interface BuildingInfo {
  /** 棟の識別子(案件内で一意) */
  id: string;
  /** 棟名(例:A棟、本館)。1棟のみなら空でもよい */
  label: string;
  /** 主たる用途の項 */
  usage: UsageCategory;
  /** 複合用途(16項)の場合に含まれる用途(16項ではテナントの用途から自動設定) */
  subUsages: UsageCategory[];
  /** 16項のテナント */
  tenants: Tenant[];
  /** 増改築の有無と内容(未入力は undefined) */
  renovation?: RenovationInfo;
  /** 延べ面積(㎡)。各階の床面積を入力した場合はその合計 */
  totalFloorArea: number;
  /** 各階の床面積(㎡、地階を含む。入力した階のみ) */
  floorAreas: Record<FloorKey, number>;
  /** 建築物の最高高さ(m。任意。台帳の棟別「最高高さ」に書く。2026年12月12日、利用者の指示) */
  height?: number;
  /** 各階の用途(任意・自由記入。例:事務所、倉庫。台帳の棟別の用途欄に書く。2026年12月12日、利用者の指示) */
  floorUses?: Record<FloorKey, string>;
  /** 地上階数 */
  floorsAbove: number;
  /** 地下階数 */
  floorsBelow: number;
  /** 収容人員(令第1条の3)の合計。階ごと(16項はテナントごと)の入力から算出 */
  capacity: number;
  /** 階ごとの収容人員(16項ではテナントの収容人員を階ごとに合計したもの) */
  floorCapacities: Record<FloorKey, number>;
  /**
   * 階ごとの収容人員の内訳(従業者等・その他(㎡割))。内訳を入力した階のみ(以前のデータは無い)。
   * 16項はテナントの内訳を階ごとに合計したもの
   */
  floorCapacityParts?: Record<FloorKey, CapacityParts>;
  /**
   * 主要構造部・内装(屋内消火栓設備の基準面積の緩和:令第11条第2項)。未選択は undefined(緩和なし)
   */
  structure?: BuildingStructure;
  /** 高さ31mを超えるか(高層建築物:法第8条の2、第8条の3) */
  isHighRise: boolean;
  /** 無窓階の有無(令第10条第1項第1号) */
  hasWindowlessFloor: boolean;
  /** 有効開口部の記録(無窓階の判定用、階ごと。記録した階のみ) */
  openingRecords: OpeningFloorRecord[];
  /** 特定一階段等防火対象物に該当するか(令第4条の2の2第2号) */
  isSingleStaircase: boolean;
  /** 管理について権原が分かれているか(統括防火管理の要否判定) */
  hasMultipleOwners: boolean;
  /** 設置されている消防用設備等 */
  installedEquipment: FireEquipmentType[];
  /** 火気使用設備・危険物等 */
  facilities: FacilityType[];
  /** 各種届出の状況 */
  notifications: Partial<Record<NotificationType, NotificationStatus>>;
}

// ---------------------------------------------------------------------------
// チェック項目マスタ
// ---------------------------------------------------------------------------

/** チェック項目のカテゴリ(現場画面でのグルーピング単位) */
export type CheckCategory =
  | 'fireManagement'  // 防火管理
  | 'notification'    // 各種届出・報告
  | 'equipment'       // 消防用設備等
  | 'evacuation'      // 避難施設の管理
  | 'fireUse'         // 火気使用設備・器具
  | 'hazmat'          // 危険物・指定可燃物
  | 'flameRetardant'; // 防炎規制

/** 根拠法令 */
export type LawName =
  | '消防法'
  | '消防法施行令'
  | '消防法施行規則'
  | '高知市火災予防条例';

export interface LegalBasis {
  law: LawName;
  /** 条項(例: "第8条第1項") */
  article: string;
  /**
   * 条番号を原典で確認済みか。
   * 条例本文との照合が済んでいないものは false とし、画面・Excelに「条番号要確認」と表示する。
   */
  verified: boolean;
}

/**
 * 適用条件(宣言的に記述し、抽出ロジックで評価する)。
 * 数値条件は「以上(gte)」で表す。
 */
export type ApplicabilityCondition =
  | { type: 'always' }
  | { type: 'usage'; in: UsageCategory[] }
  | { type: 'specified' }                           // 特定防火対象物
  | { type: 'totalFloorArea'; gte: number }
  | { type: 'hydrantArea'; gte: number }            // 延べ面積(構造により基準面積を2倍・3倍:令第11条第2項)
  | { type: 'capacity'; gte: number }
  | { type: 'floorsAbove'; gte: number }
  | { type: 'floorsBelow'; gte: number }
  | { type: 'basementArea'; gte: number }           // 地階の床面積の合計(各階の床面積を入力した場合)
  | { type: 'basementFloorArea'; gte: number }      // いずれかの地階の床面積(同上)
  | { type: 'flag'; flag: BuildingFlag }
  | { type: 'hasEquipment'; equipment: FireEquipmentType }
  | { type: 'hasFacility'; facility: FacilityType }
  /**
   * いずれかの階に設置義務がある(階ごとの設置基準 `logic/floorRequirements.ts` で判定)。
   * fallback を指定した場合、階ごとの収容人員が未入力の棟(以前の形式の案件)は fallback で判定する
   */
  | { type: 'floorRequired'; equipment: FireEquipmentType; fallback?: ApplicabilityCondition }
  | { type: 'and'; conditions: ApplicabilityCondition[] }
  | { type: 'or'; conditions: ApplicabilityCondition[] }
  | { type: 'not'; condition: ApplicabilityCondition };

/**
 * 主要構造部・内装の区分(令第11条第2項)
 * - fireResistantFinish:主要構造部が耐火構造で、壁・天井の室内に面する部分の仕上げが難燃材料 → 基準面積3倍
 * - fireResistant:主要構造部が耐火構造(上記以外)、または準耐火構造で壁・天井の仕上げが難燃材料 → 2倍
 * - other:その他(緩和なし)
 */
export type BuildingStructure = 'fireResistantFinish' | 'fireResistant' | 'other';

/** BuildingInfo のうち真偽値の項目 */
export type BuildingFlag =
  | 'isHighRise'
  | 'hasWindowlessFloor'
  | 'isSingleStaircase'
  | 'hasMultipleOwners';

/** 違反時の重要度(指導の優先度の目安) */
export type Severity = 'high' | 'medium' | 'low';

export interface ChecklistItem {
  /** 一意なID(例: "FM-001")。保存済み案件の結果と紐づくため変更しないこと。 */
  id: string;
  category: CheckCategory;
  /** 消防用設備等の項目の場合、対応する設備(設置済みかどうかの表示・指導文の使い分けに使う) */
  equipment?: FireEquipmentType;
  /** 項目名(現場画面の見出し) */
  title: string;
  /** 確認ポイント(何を見るか) */
  checkPoint: string;
  legalBasis: LegalBasis[];
  /** この項目を抽出する条件 */
  condition: ApplicabilityCondition;
  severity: Severity;
  /** 補足(設置基準の詳細・例外など) */
  note?: string;
  /** 判定・メモ以外に現場で記録する入力欄 */
  fields?: ItemFieldDef[];
  /** 判定に「任意」の代わりに「適法未設」を使う(火災通報装置。利用者の指示) */
  legalNonInstallation?: boolean;
}

/**
 * 項目ごとの追加入力欄の定義。
 * key は保存データと紐づくため変更しないこと。
 */
export type ItemFieldDef =
  | { key: string; kind: 'text'; label: string; placeholder?: string }
  | {
      key: string;
      /** 階ごとの数値入力(階は対象物の地上・地下階数から生成) */
      kind: 'perFloorNumber';
      label: string;
      unit: string;
      /** 小数を許可するか */
      decimal?: boolean;
      /**
       * 階ごとのワンタップ加算ボタン(例:消火器の10型=3単位)。押すとその階の値に add を足す。
       * 値は合計の数値のまま保存する(ボタンごとの本数は保存しない)
       */
      increments?: { label: string; add: number }[];
    };

/** 階の識別子:地上は "1","2"…、地下は "B1","B2"… */
export type FloorKey = string;

/**
 * 追加入力欄の値。入力途中の空欄を許すため文字列で保持する。
 * text → string、perFloorNumber → 階ごとの文字列
 */
export type ItemFieldValue = string | Record<FloorKey, string>;

// ---------------------------------------------------------------------------
// 検査案件・チェック結果
// ---------------------------------------------------------------------------

/**
 * 有効開口部の計上方法。
 * - sliding:引き違い窓など。開く部分(幅の1/2)を有効とする
 * - full:開き戸・開き窓など、全面を有効とする
 * - fix:FIX(はめ殺し窓。容易に破壊できるガラスのもの)。全面を有効とする
 * - autoDoor:自動ドア。入力した寸法(開いたときの有効寸法)の全面を有効とする
 * (FIX・自動ドアは利用者の指示で追加:2026年12月15日)
 */
export type OpeningKind = 'sliding' | 'full' | 'fix' | 'autoDoor';

/** 開口部の方角 */
export type OpeningDirection = '東' | '西' | '南' | '北' | '北東' | '北西' | '南東' | '南西';

/** 有効開口部(同じ寸法のものをまとめて箇所数で記録) */
export interface WindowOpening {
  id: string;
  /** 方角(未選択は空文字) */
  direction: OpeningDirection | '';
  /** 場所(自由入力。例:事務室、階段横) */
  location: string;
  kind: OpeningKind;
  /** 幅(cm、建具の外形)。未計測は undefined(判定に含めない) */
  width?: number;
  /** 高さ(cm)。未計測は undefined(判定に含めない) */
  height?: number;
  /** 箇所数 */
  count: number;
  /** 床面から開口部の下端までの高さ(cm)。任意(算定書の「床からの高さ」に書く) */
  sillHeight?: number;
  /** 窓の写真。画像本体は PhotoRecord */
  photoIds: string[];
  /** 写真ID → コメント */
  photoCaptions: Record<string, string>;
}

/** 階ごとの有効開口部の記録(規則第5条の3) */
export interface OpeningFloorRecord {
  id: string;
  /** 地上階のみ(例:'3') */
  floor: FloorKey;
  /** その階の床面積(㎡)。未入力なら判定しない */
  floorArea?: number;
  openings: WindowOpening[];
  memo: string;
  /** 全景写真。画像本体は PhotoRecord */
  photoIds: string[];
  /** 写真ID → コメント */
  photoCaptions: Record<string, string>;
}

/** 検査員(階級・氏名) */
export interface Inspector {
  /** 消防吏員の階級(例:消防司令補)。未選択は空文字 */
  rank: string;
  name: string;
}

/**
 * 判定:適 / 適法未設 / 否 / 該当なし。
 * 適法未設(compliantNotInstalled)は、設置しないことが法令上認められている(例:火災通報装置の免除)場合。
 * 適と同じ扱い(件数は適に数え、台帳の記号は○)。`ChecklistItem.legalNonInstallation` の項目でのみ選べる
 */
export type CheckResult = 'compliant' | 'compliantNotInstalled' | 'nonCompliant' | 'notApplicable';

export const CHECK_RESULT_LABELS: Record<CheckResult, string> = {
  compliant: '適',
  compliantNotInstalled: '適法未設',
  nonCompliant: '否',
  notApplicable: '該当なし',
};

/** 適として扱う判定か(適・適法未設) */
export function isCompliant(r: CheckResult | null | undefined): boolean {
  return r === 'compliant' || r === 'compliantNotInstalled';
}

/**
 * 項目の判定ボタン(並び順)。適法未設の項目は「任意(該当なし)」の代わりに適と否の間へ「適法未設」を置く。
 * current(保存済みの判定)がボタンに無い場合(以前の形式の値)は末尾に加え、選び直せるようにする
 */
export function resultOptions(item: Pick<ChecklistItem, 'legalNonInstallation'>, current?: CheckResult | null): CheckResult[] {
  const list: CheckResult[] = item.legalNonInstallation
    ? ['compliant', 'compliantNotInstalled', 'nonCompliant']
    : ['compliant', 'nonCompliant', 'notApplicable'];
  if (current && !list.includes(current)) list.push(current);
  return list;
}

/** 判定の表示名。消防用設備等の項目は「該当なし」を「任意」と表示する(利用者の指示。保存する値は同じ) */
export function checkResultLabel(r: CheckResult, category?: CheckCategory): string {
  if (r === 'notApplicable' && category === 'equipment') return '任意';
  return CHECK_RESULT_LABELS[r];
}

export interface CheckEntry {
  /** 棟ID */
  buildingId: string;
  /** チェック項目マスタのID */
  itemId: string;
  /** 未判定は null */
  result: CheckResult | null;
  memo: string;
  /** 追加入力欄の値(ItemFieldDef.key → 値)。加算ボタンの押した回数は "キー:counts"(`incrementCountsKey`) */
  fields?: Record<string, ItemFieldValue>;
  /** 添付写真のID(撮影・追加順)。画像本体は PhotoRecord として別に保存する */
  photoIds?: string[];
  /** 写真ごとのコメント(撮影場所など)。写真ID → コメント */
  photoCaptions?: Record<string, string>;
  /**
   * 指導事項(様式第5号)に記載する指導文(選んだ順)。例文・自分で追加した文の本文をそのまま持つ。
   * 未選択(undefined または空)のときは標準の指導文を使う。
   */
  instructions?: string[];
  /**
   * 現場チェック(階ごと)で入力した不備(試験版:2027年1月2日、利用者の指示)。
   * 適否は適否判定の画面でまとめて決める(不備があれば「否」の候補)。以前の案件には無い(空として扱う)
   */
  floorDefects?: FloorDefect[];
  /**
   * 現場チェックで記録した火を使用する設備等・少量危険物・指定可燃物(1台・1か所ごと)。
   * 台帳裏の各種届出事項に1件1行で書く(試験版:2027年1月2日、利用者の指示)
   */
  equipmentRecords?: EquipmentRecord[];
  /** ISO 8601 */
  updatedAt: string;
}

/** 現場チェックで記録した設備等(火を使用する設備等・少量危険物・指定可燃物)の1件 */
export interface EquipmentRecord {
  id: string;
  /** 階(FloorKey) */
  floor: FloorKey;
  /** 場所(例:電気室) */
  place: string;
  /** 変電設備・発電設備の項目のみ:どちらか */
  facility?: 'substation' | 'generator';
  /** 届出年月日(YYYY-MM-DD。未入力は '') */
  date: string;
  /** 届出番号(「第 ○ 号」の○) */
  number: string;
  /** 少量危険物・指定可燃物のみ:数量(品名も書ける。例:灯油 400L) */
  quantity?: string;
  /** この設備(届出)の写真(同じ階に2台あるときなど、届出ごとに分けて撮る) */
  photoIds?: string[];
  photoCaptions?: Record<string, string>;
}

/** 現場チェックで入力した不備(1件) */
export interface FloorDefect {
  id: string;
  /** 階(FloorKey)。階によらないもの(届出など)は '' */
  floor: FloorKey;
  /** 場所(例:事務室前)。指導事項に階とともに書く(2027年1月2日、利用者の指示。以前の試験版の記録には無い) */
  place?: string;
  /** 不備の種類(例:未設置、未警戒、物件存置)。指導事項には書かない */
  kind: string;
  /** 内容(自由記入。例:表示灯球切れ)。指導事項に場所の後ろの括弧で書く */
  memo: string;
}

export type CaseStatus = 'draft' | 'inspecting' | 'completed';

export interface BuildingChecklist {
  buildingId: string;
  itemIds: string[];
}

/** 検査案件(端末内に保存する単位) */
export interface InspectionCase {
  /** crypto.randomUUID() */
  id: string;
  status: CaseStatus;
  /** 検査日(YYYY-MM-DD) */
  inspectionDate: string;
  /** 検査員 */
  inspectors: Inspector[];
  /** 査察員の所属・問い合わせ先 */
  office?: OfficeInfo;
  /** 対象物(敷地)全体の情報 */
  site: SiteInfo;
  /** 棟(1つ以上) */
  buildings: BuildingInfo[];
  /** 棟ごとに抽出された項目IDの並び(抽出時点のスナップショット) */
  checklists: BuildingChecklist[];
  /** 結果。キーは entryKey(棟ID, 項目ID) */
  entries: Record<string, CheckEntry>;
  /** 案件全体の備考 */
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * 添付写真(端末内のIndexedDBに案件とは別に保存)。
 * 画像は長辺を縮小したJPEGで保持し、一覧表示用に縮小版も持つ。
 */
export interface PhotoRecord {
  id: string;
  caseId: string;
  itemId: string;
  /** 表示・Excel出力用(JPEG) */
  blob: Blob;
  /** 一覧表示用の縮小版(JPEG) */
  thumb: Blob;
  width: number;
  height: number;
  /** 追加日時(ISO 8601) */
  createdAt: string;
}

/**
 * 参考資料(利用者が端末に取り込んだPDF・画像)。
 * 端末内のIndexedDBにのみ保存し、外部へは送信しない。案件とは独立。
 */
export interface ReferenceRecord {
  id: string;
  title: string;
  /** 分類(例:設置基準、点検要領)。未指定は空文字 */
  category: string;
  kind: 'pdf' | 'image';
  blob: Blob;
  /** PDFのページ数(画像は1) */
  pageCount: number;
  /** 取り込み元のファイル名 */
  fileName: string;
  createdAt: string;
  updatedAt: string;
}
