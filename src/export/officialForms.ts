/**
 * 高知市査察事務処理マニュアルの様式をExcelシートとして出力する。
 *
 *   様式第4号   査察結果通知書 … 判定「否」がある場合
 *   様式第4号の2 査察結果通知書 … 判定「否」が無い場合(不備事項なしの文面)
 *   (通知書は交付用と、上部に決裁欄(係・主任・係長・統括・副所長・署長)を付けた決裁用の2枚)
 *   様式第5号 指導事項       … 判定「否」がある場合のみ
 *   様式第7号 改善計画・結果報告書 … 判定「否」がある場合のみ(関係者が記入する欄は空欄)
 *
 * 発送番号(防第 号)・通知年月日・受領欄は手書き・後入力のため空欄とする。
 */
import type ExcelJS from 'exceljs';
import { entryNoteLines } from '../logic/phases';
import { getChecklistItem } from '../data/checklistItems';
import { instructionFor } from '../data/instructions';
import { buildingName, checklistOf, entryKey } from '../logic/inspectionCase';
import type { BuildingInfo, ChecklistItem, InspectionCase, Inspector, PersonInfo } from '../types/inspection';
import { estimateLines } from './format';
import { formatCitation, formatPhone, spacedName, stationOf, toOfficialDigits, toWareki } from './officialFormat';

type Worksheet = ExcelJS.Worksheet;

/** 様式の字体(Windows の Excel の表記。全角のＭＳ+半角スペース) */
const FONT = 'ＭＳ 明朝';
/** A4縦に収まる10列のグリッド(1列 ≒ 半角8.6文字) */
const COLS = 10;
const COL_WIDTH = 8.6;
const LINE = 16;
/** 改善計画・結果報告書の指導事項の字体の大きさ(2行に収まる最大のものを使う) */
const PLAN_TITLE_SIZES = [10.5, 10, 9.5, 9, 8.5, 8];

/** 改善計画・結果報告書の表の最低行数(枠数) */
const MIN_PLAN_ROWS = 7;
const thin = { style: 'thin' as const, color: { argb: 'FF000000' } };
/**
 * 通知書の罫線。黒の細線では太く、極細(hair)では細すぎたため、細線を濃い灰色にして原本の線に近づける(利用者の指示)
 */
const light = { style: 'thin' as const, color: { argb: 'FF595959' } };
type Line = typeof thin | typeof light;

/** 指導事項(判定「否」)1件 */
/** 指摘箇所(棟と、その棟の判定「否」の項目に書いたメモ) */
export interface FindingPlace {
  building: BuildingInfo;
  bIndex: number;
  memo: string;
}

/**
 * 指導事項1件。同じ項目が複数の棟で「否」なら敷地で1件にまとめ、棟ごとの指摘箇所を places に並べる
 * (2026年12月30日、利用者の指示:棟ごとではなく敷地にまとめ、棟や場所は指導事項の下に書く)
 */
export interface Finding {
  no: number;
  item: ChecklistItem;
  /** 指導文(選んだ文。未選択なら標準の指導文)。棟ごとの文を順に並べ、同じ文は1つにする */
  instructions: string[];
  places: FindingPlace[];
}

/** 選んだ指導文(空・空白のみの文は除く)。1つも無ければ標準の指導文 */
export function selectedInstructions(selected: string[] | undefined, itemId: string, building: BuildingInfo): string[] {
  const list = (selected ?? []).map((t) => t.trim()).filter(Boolean);
  return list.length ? list : [instructionFor(itemId, building)].filter(Boolean);
}

/**
 * 判定「否」の項目を、敷地で項目ごとにまとめて通し番号で並べる。
 * 順は棟の順・項目の順で最初に出てきた順(1棟目の項目が先、2棟目で初めて出た項目はその後)
 */
export function collectFindings(c: InspectionCase): Finding[] {
  const byItem = new Map<string, Finding>();
  c.buildings.forEach((building, bIndex) => {
    for (const id of checklistOf(c, building.id)) {
      const entry = c.entries[entryKey(building.id, id)];
      if (entry?.result !== 'nonCompliant') continue;
      const item = getChecklistItem(id);
      if (!item) continue;
      let f = byItem.get(id);
      if (!f) {
        f = { no: byItem.size + 1, item, instructions: [], places: [] };
        byItem.set(id, f);
      }
      for (const text of selectedInstructions(entry.instructions, id, building)) {
        if (!f.instructions.includes(text)) f.instructions.push(text);
      }
      // 現場チェックの不備(階・種類・場所)と、判定で書いたメモ(試験版)
      f.places.push({ building, bIndex, memo: entryNoteLines(entry).join('\n') });
    }
  });
  return [...byItem.values()];
}

/**
 * 指導事項の下に書く指摘箇所の行(字下げは全角空白の数)。
 * 見出しの言葉は付けない(「指摘箇所」は不要:2026年12月30日、利用者の指示)。
 * 棟が複数の案件は「【棟名】」の下に、メモを1行ずつ「・」で並べる(メモの改行で場所を分けられる)。
 * 1棟の案件は棟名を書かずメモだけ。メモが無い棟は棟名だけ書く
 */
export function placeLines(f: Finding, multi: boolean): [text: string, indent: number][] {
  const out: [string, number][] = [];
  const memoLines = (p: FindingPlace) =>
    p.memo
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean);
  if (isSiteWide(f.item)) {
    // 敷地にかかる指導事項(防火管理・届出)は棟名を書かない(2026年12月30日、利用者の指示)。場所のメモは同じ行を1つに
    const lines = [...new Set(f.places.flatMap(memoLines))];
    for (const l of lines) out.push([`・${l}`, 3]);
    return out;
  }
  for (const p of f.places) {
    if (multi) out.push([`【${buildingName(p.building, p.bIndex)}】`, 3]);
    for (const l of memoLines(p)) out.push([`・${l}`, multi ? 4 : 3]);
  }
  return out;
}

/**
 * 棟ではなく敷地(防火対象物の管理)にかかる項目:防火管理(防火管理者・消防計画・訓練・統括・点検報告)と届出。
 * 設備・避難施設・火気使用設備・危険物・防炎物品は棟にあるものなので棟名を書く
 */
export function isSiteWide(item: ChecklistItem): boolean {
  return item.category === 'fireManagement' || item.category === 'notification';
}

/** 上下の余白(インチ)の既定値 */
const MARGIN_TOP = 0.7;
const MARGIN_BOTTOM = 0.6;

/**
 * シートの共通設定。widths は列幅(合計は COLS * COL_WIDTH にそろえる。用紙の幅に収まる)。
 * 上下の余白は様式ごとに、いま使っている様式の印刷位置に合わせる
 */
function setup(
  ws: Worksheet,
  { widths, top = MARGIN_TOP, bottom = MARGIN_BOTTOM, left = 0.7, right = 0.6 }: { widths?: number[]; top?: number; bottom?: number; left?: number; right?: number } = {},
) {
  const w = widths ?? Array.from({ length: COLS }, () => COL_WIDTH);
  ws.columns = w.map((width) => ({ width }));
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left, right, top, bottom, header: 0.3, footer: 0.3 },
  };
  ws.properties.defaultRowHeight = LINE + 2;
}

/** A4縦(842pt)から上下の余白を除いた印刷範囲の高さ(pt) */
const printableHeight = (top: number, bottom: number) => 842 - (top + bottom) * 72;

/** 列 c1〜c2 の幅の合計(文字数) */
function spanWidth(ws: Worksheet, c1: number, c2: number): number {
  let sum = 0;
  for (let c = c1; c <= c2; c++) sum += ws.getColumn(c).width ?? COL_WIDTH;
  return sum;
}

interface CellOpts {
  size?: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle';
  border?: boolean;
  /** 字下げ(枠線に文字が付かないように) */
  indent?: number;
  /** 罫線の太さ(既定は細線) */
  line?: Line;
}

/** 結合したセルに値を入れる(r1..r2 行, c1..c2 列。1始まり)。数字は公用文の書き方(1桁は全角、2桁以上は半角)にそろえる */
function put(ws: Worksheet, r1: number, c1: number, r2: number, c2: number, value: string, o: CellOpts = {}) {
  if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
  const cell = ws.getCell(r1, c1);
  cell.value = toOfficialDigits(value);
  cell.font = { name: FONT, size: o.size ?? 10.5, bold: o.bold };
  cell.alignment = { horizontal: o.align ?? 'left', vertical: o.valign ?? 'middle', wrapText: true, indent: o.indent };
  if (o.border) box(ws, r1, c1, r2, c2, o.line);
}

/** 範囲の外周に罫線を引く */
function box(ws: Worksheet, r1: number, c1: number, r2: number, c2: number, line: Line = thin) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      cell.border = {
        ...cell.border,
        ...(r === r1 ? { top: line } : {}),
        ...(r === r2 ? { bottom: line } : {}),
        ...(c === c1 ? { left: line } : {}),
        ...(c === c2 ? { right: line } : {}),
      };
    }
  }
}

function height(ws: Worksheet, r: number, lines: number) {
  ws.getRow(r).height = Math.max(LINE + 2, lines * LINE + 4);
}


/** 「○○株式会社 代表取締役 ○○　○○」 */
function personLine(p: PersonInfo | undefined): string {
  // 社名・役職の語の間の空白(半角を含む)も全角1字にそろえる
  return p ? [spacedName(p.org), spacedName(p.title), spacedName(p.name)].filter(Boolean).join('　') : '';
}

/** 査察員・担当者の「階級　姓　名」 */
function inspectorLine(i: Inspector | undefined): string {
  return i ? [i.rank.trim(), spacedName(i.name)].filter(Boolean).join('　') : '';
}

/** 決裁欄の項目(左から) */
export const APPROVAL_ROLES = ['係', '主任', '係長', '統括', '副所長', '署長'];

// ---------------------------------------------------------------------------
// 様式第4号・第4号の2 査察結果通知書
// 指導事項がある場合は様式第4号、無い場合は様式第4号の2(本文以外は同じ)
//
// 配置は、利用者がいま使っている通知書の Excel(細かい方眼:58列・行の高さ9.75pt)と同じ方眼・同じ行で作る
// (利用者の指示:2026年12月15日)。原本はリポジトリに入れない。
// 原本の方眼(列13px)のままだと用紙に入らず、Excel が1ページに合わせて約87%以下に縮めて印刷し、
// 画面では11ptの文字が印刷でかなり小さくなった(利用者の指摘)。そのため列を12pxにし、余白を狭めて、
// 縮小せず(100%)に用紙に収まる大きさにする(本文の1行は約44字)。
// 原本の1〜5行目(決裁欄)は、このアプリの決裁欄(項目名・約1.5cmの押印欄・1行あける)に置き換える
// ---------------------------------------------------------------------------

/** 方眼の列数(A〜BF。印刷範囲。枠は B〜BE) */
const GRID_COLS = 58;
/**
 * 方眼1列の幅:12px(このブックの既定 Calibri 11=7px で換算)。58列で約522pt となり、
 * A4縦から左右の余白(0.5インチずつ)を除いた幅(約523pt)に縮小せずに収まる
 */
const GRID_COL_WIDTH = 12 / 7;
const GRID_ROW = 9.75;
/** 決裁欄1項目の列数(5列=約45pt。以前の決裁欄と同じ幅) */
const APPROVAL_SPAN = 5;
/**
 * 決裁欄の左端の列。1列目からだと台帳(ファイル)に綴じたときに「係」の欄が綴じ代で少し隠れるため、
 * 1欄ぶん(5列)右へずらし、以前の「主任」の位置から始める(2026年12月30日、利用者の指示)
 */
const APPROVAL_START = 1 + APPROVAL_SPAN;
/** 押印欄の高さ(pt)。約1.5cm(印刷時) */
const STAMP_HEIGHT = 42;
/** 本文1行の幅(全角の字数)。C〜BE列(55列×12px≒495pt)に11ptの文字で45字。余裕を見て44字 */
const BODY_LINE_CHARS = 44;
/**
 * 様式第5号(指導事項)の1行の字数(全角。半角は0.5)。職場のPCの印刷プレビューで、指導文の1行目は
 * 字下げの2字を含めて全角43字、見出しは「…火災予防」(42.5字ぶん)まで入った(2026年12月30日、写真で確認)。
 * 印刷と同じ位置で改行を入れる(画面の表示は印刷より少し詰まって見えることがある)
 */
const GUIDANCE_LINE_CHARS = 43;
/** 行頭に来てはいけない文字(句読点・閉じ括弧) */
const NO_LINE_START = '、。,.)）」』';

/** 本文を1行の字数で区切る(半角は0.5字。句読点が行頭に来るときは前の行に付ける) */
export function wrapBody(text: string, max = BODY_LINE_CHARS): string[] {
  return wrapHanging(text, '', '', max);
}

/**
 * 1行目の頭に first、2行目以降の頭に rest を付けて、字下げを含めて1行の字数で区切る
 * (様式第5号:2行目を1行目の文字の頭の1字左から始める。2026年12月30日、利用者の指示)
 */
export function wrapHanging(text: string, first: string, rest: string, max: number): string[] {
  const out: string[] = [];
  const widthOf = (t: string) => [...t].reduce((w, ch) => w + (/[\x20-\x7e]/.test(ch) ? 0.5 : 1), 0);
  for (const para of text.split('\n')) {
    let line = first;
    let w = widthOf(first);
    let body = false;
    for (const ch of para) {
      const cw = /[\x20-\x7e]/.test(ch) ? 0.5 : 1;
      if (w + cw > max && body && !NO_LINE_START.includes(ch)) {
        out.push(line);
        line = rest;
        w = widthOf(rest);
        body = false;
      }
      line += ch;
      w += cw;
      body = true;
    }
    out.push(line);
  }
  return out;
}

/**
 * 決裁欄:用紙の最上部、様式番号の上。1行目に項目名、2行目(約1.5cm)を押印欄にする。
 * 交付用でも同じ行の高さを空けておき、2枚で各欄の位置をそろえる
 */
function addApprovalBox(ws: Worksheet) {
  APPROVAL_ROLES.forEach((role, i) => {
    const c1 = APPROVAL_START + i * APPROVAL_SPAN;
    const c2 = c1 + APPROVAL_SPAN - 1;
    put(ws, 1, c1, 1, c2, role, { align: 'center', border: true, size: 9, line: light });
    put(ws, 2, c1, 2, c2, '', { border: true, line: light });
  });
}

/**
 * 手で入力する数字の表示形式:10未満は全角(［DBNum3］=全角数字)、10以上は半角。
 * Excel は数字を入力すると半角で表示するため(利用者の指摘:2026年12月24日)
 */
export const HANDWRITTEN_DIGITS = '[<10][DBNum3]0;0';

export function addNoticeSheet(
  wb: ExcelJS.Workbook,
  c: InspectionCase,
  hasFindings: boolean,
  { approval = false }: { approval?: boolean } = {},
) {
  const ws = wb.addWorksheet(approval ? '査察結果通知書(決裁用)' : '査察結果通知書');
  ws.columns = Array.from({ length: GRID_COLS }, () => ({ width: GRID_COL_WIDTH }));
  ws.properties.defaultRowHeight = GRID_ROW;
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
    // 縮小せずに収まるよう、余白は原本(左右0.7・上下0.75インチ)より狭くする。
    // 1ページに合わせる設定は、画面の拡大率などで少しはみ出したときの保険(通常は100%で印刷される)
    margins: { left: 0.5, right: 0.5, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
  };
  // 交付用と決裁用は同じ行構成(決裁用は1〜2行目に決裁欄を置くだけ)
  if (approval) addApprovalBox(ws);
  const site = c.site;
  const rep = site.representative;
  const department = c.office?.department ?? '';
  const station = stationOf(department) || '○○消防署';
  const date = toWareki(c.inspectionDate);
  const line = light;
  const size = 11;
  /** 原本の行番号(6行目以降)→このシートの行番号(原本の決裁欄5行を、決裁欄2行+空き1行に置き換える) */
  const R = (row: number) => row - 2;
  /** 方眼の2行ぶんに1行の文字を入れる(原本と同じ) */
  const text = (row: number, c1: number, c2: number, value: string, o: CellOpts = {}) =>
    put(ws, R(row), c1, R(row) + 1, c2, value, { size, ...o });

  /**
   * 手で数字を入力するセル(発送番号・年月日)。ＭＳ 明朝・上下左右中央で、
   * 入力した数字も公用文の書き方(1桁は全角、2桁以上は半角)で表示する表示形式を付ける
   */
  const inputCell = (row: number, c1: number, c2: number) => {
    text(row, c1, c2, '', { align: 'center' });
    ws.getCell(R(row), c1).numFmt = HANDWRITTEN_DIGITS;
  };

  // 列番号(原本):A=1, B=2, C=3, I=9, AC=29, AD=30, AI=35, AL=38, AO=41, BE=57
  text(6, 1, 10, hasFindings ? '様式第4号' : '様式第4号の2');
  // 発送番号・日付(数字は空欄で、入力用のセルを置く。原本どおり「防第」「令和」を AO 列から、「号」「日」を BC 列まで)
  text(9, 41, 45, '防第');
  inputCell(9, 46, 50); // 発送番号を入力するセル(「防第」と「号」の間の中央)
  text(9, 51, 55, '号', { align: 'right' });
  text(11, 41, 43, '令和');
  inputCell(11, 44, 45); // 年・月・日の数字を入力するセル
  text(11, 46, 47, '年', { align: 'center' });
  inputCell(11, 48, 49);
  text(11, 50, 51, '月', { align: 'center' });
  inputCell(11, 52, 53);
  text(11, 54, 55, '日', { align: 'center' });

  // 名宛人(関係者)
  text(13, 2, 57, site.address);
  text(15, 2, 57, spacedName(rep?.org));
  text(17, 2, 57, `${[spacedName(rep?.title), spacedName(rep?.name)].filter(Boolean).join('　')}　様`);

  // 発信者(査察員:主担当者又は階級上位者の1名=検査員の1人目)。見出しは標題の「通」の位置(AD列)
  text(23, 30, 34, '所　属', { align: 'center' });
  text(23, 35, 57, `　${department}`);
  text(25, 30, 34, '査察員', { align: 'center' });
  text(25, 35, 57, `　${inspectorLine(c.inspectors[0])}`);

  put(ws, R(30), 1, R(33), 57, '査　察　結　果　通　知　書', { align: 'center', bold: true, size });

  const witness = personLine(site.witness);
  text(37, 2, 7, '所在地');
  text(37, 9, 57, `　${site.address}`);
  text(40, 2, 7, '名　称');
  text(40, 9, 57, `　${site.name}`);
  text(43, 2, 7, '立会者');
  text(43, 9, 57, witness ? `　${witness}　様` : '');

  // 本文:枠は B47〜BE60。文は49行目から2行ごとに1行(原本どおり)
  const body = hasFindings
    ? `　上記対象物は${date}消防法第４条により立入検査を実施したところ、別紙のとおり火災予防上の不備事項があるので、是正するよう指導します。\n` +
      `　なお、この指導事項については通知書受領後20日以内に別添の改善計画・結果報告書に改善内容を記入し、${station}に提出してください。`
    : `　上記対象物は${date}消防法第４条により立入検査を実施したところ、特に火災予防上の不備事項がなかったので通知します。`;
  const lines = wrapBody(toOfficialDigits(body));
  // 6行(49〜59行目)を超える場合は枠を下に広げる
  const extra = Math.max(0, lines.length - 6) * 2;
  const S = (row: number) => R(row) + (row > 60 ? extra : 0);
  lines.forEach((l, i) => put(ws, R(49 + i * 2), 3, R(49 + i * 2) + 1, 57, l, { size }));
  box(ws, R(47), 2, S(60), 57, line);

  // 問い合わせ先・受領欄(61〜66行目)
  const at = (row: number, c1: number, c2: number, value: string, o: CellOpts = {}) =>
    put(ws, S(row), c1, S(row) + 1, c2, value, { size, ...o });
  at(61, 2, 28, '（注）お問い合わせ先');
  at(63, 2, 28, `　　　　${station}`);
  at(65, 2, 28, `　　　　　ＴＥＬ　${formatPhone(c.office?.phone ?? '')}`);
  box(ws, S(61), 2, S(66), 28, line);
  put(ws, S(61), 30, S(63), 37, '受領年月日', { size });
  put(ws, S(61), 38, S(63), 57, '年　　　月　　　日', { size, align: 'center' });
  box(ws, S(61), 29, S(63), 57, line);
  put(ws, S(64), 30, S(66), 37, '受領者氏名', { size });
  box(ws, S(64), 29, S(66), 57, line);

  // 備考(67〜76行目)
  put(ws, S(67), 2, S(76), 4, '備\n考', { size, align: 'center' });
  box(ws, S(67), 2, S(76), 4, line);
  box(ws, S(67), 5, S(76), 57, line);

  // 行の高さ:決裁欄の行は以前と同じ。それ以外は原本どおり9.75pt(合計約768pt。印刷できる高さ約784pt に収まる)
  const last = S(76);
  for (let r = 1; r <= last; r++) ws.getRow(r).height = GRID_ROW;
  ws.getRow(1).height = 16; // 決裁欄の項目名
  ws.getRow(2).height = STAMP_HEIGHT; // 押印欄
  ws.getRow(3).height = 18; // 決裁欄と様式番号の間(1行空ける)
  ws.pageSetup.printArea = `A1:BF${last}`;
}

// ---------------------------------------------------------------------------
// 様式第5号 指導事項
// ---------------------------------------------------------------------------

export function addGuidanceSheet(wb: ExcelJS.Workbook, c: InspectionCase, findings: Finding[]) {
  const ws = wb.addWorksheet('指導事項');
  // いま使っている様式と同じく、枠は用紙の上端近くから下端近くまで。見出しの列は枠の幅の約1/8
  const top = 0.5;
  const bottom = 0.7;
  const label = 10.5;
  setup(ws, { top, bottom, widths: [label, ...Array.from({ length: COLS - 1 }, () => (COLS * COL_WIDTH - label) / (COLS - 1))] });
  const multi = c.buildings.length > 1;

  put(ws, 1, 1, 1, 3, '様式第5号');
  put(ws, 2, 1, 2, 1, '検　査　日', { align: 'center', border: true });
  put(ws, 2, 2, 2, 10, toWareki(c.inspectionDate), { border: true, indent: 1 });
  put(ws, 3, 1, 3, 1, '名　　　称', { align: 'center', border: true });
  put(ws, 3, 2, 3, 10, c.site.name, { border: true, indent: 1 });
  put(ws, 4, 1, 4, 10, '指　　導　　事　　項', { align: 'center', border: true });
  [2, 3, 4].forEach((r) => (ws.getRow(r).height = 22));

  let r = 5;
  /**
   * 1行を書く。枠線から離すため Excel の字下げ1、さらに段落ごとに全角空白で字下げ。
   * 1行に入らないときは印刷と同じ位置で改行を入れ、2行目以降は1行目の文字の頭の1字左から始める
   * (Excel の自動の折り返しだと行頭から始まった。2026年12月30日、利用者の指示)。
   * 見出しは「１」の次(「１」と項目名の間)を文字の頭とみなし、2行目を全角1字下げる
   */
  const line = (text: string, indent = 0, rest = Math.max(0, indent - 1)) => {
    const lines = wrapHanging(toOfficialDigits(text), '　'.repeat(indent), '　'.repeat(rest), GUIDANCE_LINE_CHARS);
    put(ws, r, 1, r, 10, lines.join('\n'), { valign: 'top', indent: 1 });
    height(ws, r, lines.length);
    r++;
  };
  const blank = () => {
    ws.getRow(r).height = 8;
    r++;
  };

  // 棟ごとに分けず敷地でまとめ、項目ごとに指導文の下へ棟・場所を書く(2026年12月30日、利用者の指示)
  // 1行目は敷地の名称(いま使っている様式のとおり「敷地　：　名称」)
  line(`敷地　：　${c.site.name}`);
  blank();
  for (const f of findings) {
    line(`${toZenkaku(f.no)}　${f.item.title}について(${formatCitation(f.item.legalBasis)})`, 0, 1);
    // 改行を含む文(例:「下記の方法」に続く(イ)(ロ))は行ごとに字下げする
    for (const text of f.instructions) for (const para of text.split('\n')) line(para, 2);
    for (const [text, indent] of placeLines(f, multi)) line(text, indent);
    blank();
  }
  // 枠を用紙の下端近くまで伸ばす(いま使っている様式と同じ見た目にする)。内容が1ページを超える場合はそのまま
  const used = Array.from({ length: r - 1 }, (_, i) => ws.getRow(i + 1).height ?? LINE + 2).reduce((a, b) => a + b, 0);
  // Excel の行の高さは最大409ptのため、残りを複数行に分ける(端数の誤差で2ページ目に出ないよう少し控える)
  let remaining = Math.max(LINE, printableHeight(top, bottom) - 6 - used);
  for (;;) {
    ws.getRow(r).height = Math.min(400, remaining);
    remaining -= 400;
    if (remaining <= 0) break;
    r++;
  }
  box(ws, 5, 1, r, 10);
}

// ---------------------------------------------------------------------------
// 様式第7号 改善計画・結果報告書
// ---------------------------------------------------------------------------

export function addImprovementSheet(wb: ExcelJS.Workbook, c: InspectionCase, findings: Finding[]) {
  const ws = wb.addWorksheet('改善計画・結果報告書');
  // 列幅はいま使っている様式の表に合わせる:番号(約6%)・指導事項(約35%)・改修計画・結果の内容(約35%)・改修(計画)日(約24%)
  // 表の列 = 1 / 2〜4 / 5〜7 / 8〜10
  const total = COLS * COL_WIDTH;
  const no = total * 0.056;
  const item = (total * 0.345) / 3;
  const content = (total * 0.353) / 3;
  const date = (total - no - item * 3 - content * 3) / 3;
  setup(ws, { top: 0.75, bottom: 0.5, widths: [no, item, item, item, content, content, content, date, date, date] });
  const rep = c.site.representative;
  const station = stationOf(c.office?.department ?? '');
  const heights: [row: number, pt: number][] = [];
  const h = (row: number, pt: number) => heights.push([row, pt]);

  put(ws, 1, 1, 1, 4, '様式第7号(第23条)');
  h(1, 16);
  put(ws, 2, 1, 2, 10, '改　善　計　画　・　結　果　報　告　書', { align: 'center', bold: true, size: 11 });
  h(2, 15);
  put(ws, 3, 7, 3, 10, '令和　　年　　月　　日', { align: 'right', indent: 2 });
  h(3, 16);
  put(ws, 4, 1, 4, 6, `　${station || '高知市　　　消防署'}長　　様`);
  h(4, 22);
  h(5, 12);

  // 報告者欄(建物は記入済み、関係者・担当者は関係者が記入)。(関係者)(担当者)の下の欄は1字下げる
  const right: [label: string, value: string, indent: number, pt: number][] = [
    ['所在地', c.site.address, 0, 18],
    ['建物名称', c.site.name, 0, 18],
    ['', '', 0, 12],
    ['(関係者)', '', 0, 17],
    ['所在地', '', 1, 17],
    ['社名・職・氏名', spacedName(rep?.org), 1, 17],
    ['', [spacedName(rep?.title), spacedName(rep?.name)].filter(Boolean).join('　'), 1, 17],
    ['電話', '', 1, 17],
    ['', '', 0, 12],
    ['(担当者)', '', 0, 17],
    ['所在地', '', 1, 17],
    ['社名・職・氏名', '', 1, 17],
    ['電話', '', 1, 17],
  ];
  let r = 6;
  for (const [k, v, indent, pt] of right) {
    put(ws, r, 5, r, 6, k, { indent });
    put(ws, r, 7, r, 10, v);
    h(r, pt);
    r++;
  }
  h(r, 14);
  r++;
  put(ws, r, 1, r, 10, `　${toWareki(c.inspectionDate)}の消防法第４条に基づく指導事項の改修について、下記のとおり報告します。`);
  h(r, 16);
  r++;

  // 表
  put(ws, r, 1, r, 1, '番号', { align: 'center', border: true, size: 9.5 });
  put(ws, r, 2, r, 4, '指導事項', { align: 'center', border: true });
  put(ws, r, 5, r, 7, '改修計画・結果の内容', { align: 'center', border: true });
  put(ws, r, 8, r, 10, '改修(計画)日', { align: 'center', border: true });
  h(r, 21);
  r++;
  // 指導事項は項目名のみ(棟名は書かない。利用者の指示:2026年12月3日)
  const filled = findings.map((f) => ({ no: toZenkaku(f.no), title: `${f.item.title}について` }));
  // 予備の空欄を2行設け、指導事項が少なくても最低7行(枠)にする
  const blanks = Math.max(MIN_PLAN_ROWS - filled.length, 2);
  const rows = [...filled, ...Array.from({ length: blanks }, () => ({ no: '', title: '' }))];
  // 2行で1枠(いま使っている様式の1枠 ≒ 38pt)。指導事項が長い場合は広げ、全部の枠を同じ高さにそろえる(利用者の指示:2026年12月3日)
  // 指導事項はなるべく2行に収まるよう字体を小さくする(10.5pt から 8pt まで。利用者の指示:2026年12月3日)
  const titleWidth = spanWidth(ws, 2, 4) * 0.95;
  const fit = (title: string) => {
    const size = PLAN_TITLE_SIZES.find((sz) => estimateLines(title, (titleWidth * 10.5) / sz) <= 2) ?? PLAN_TITLE_SIZES.at(-1)!;
    return { size, lines: estimateLines(title, (titleWidth * 10.5) / size) };
  };
  const pt = Math.max(19, ...rows.map((x) => {
    const f = fit(x.title);
    return Math.ceil((f.lines * LINE * (f.size / 10.5) + 4) / 2);
  }));
  for (const x of rows) {
    put(ws, r, 1, r + 1, 1, x.no, { align: 'center', valign: 'middle', border: true });
    // 指導事項は枠の上下の中央(上揃えだった。2026年12月30日、利用者の指示)
    put(ws, r, 2, r + 1, 4, x.title, { valign: 'middle', border: true, size: fit(x.title).size });
    put(ws, r, 5, r + 1, 7, '', { border: true });
    put(ws, r, 8, r, 10, '年　　月　　日', { align: 'right', border: true, indent: 1 });
    // ＭＳ 明朝では全角の空白だと列幅に収まらず折り返すため、半角の空白で区切り10ptにする
    put(ws, r + 1, 8, r + 1, 10, '□ 改修済  □ 改修計画', { align: 'center', border: true, size: 10 });
    h(r, pt);
    h(r + 1, pt);
    r += 2;
  }

  const notes = [
    '『改修計画・結果の内容』欄には、改修した内容又は計画を簡潔に記載してください。',
    '『改修(計画)日』欄の改修済又は改修計画のいずれかの□印にレ点を付けてください。',
    'この報告書は、査察結果通知書又は是正指導書を受領してから、20日以内に報告してください。',
    '改修済のものは、写真やコピー等の資料を添付してその状況が判別できるようにしてください。',
  ];
  for (const n of notes) {
    // 「・」は表の左端から1字ほど内側に置き、文はその右に続ける
    put(ws, r, 1, r, 1, '・', { align: 'right', size: 10 });
    put(ws, r, 2, r, 10, n, { size: 10 });
    // 10pt なら1行に収まる(ＭＳ 明朝で約42字、列2〜10の幅は約460pt)
    h(r, 19);
    r++;
  }
  h(r, 26);
  r++;
  // 担当者氏名には査察員(通知書と同じく検査員の1人目)の階級・氏名を記載する。用紙の右寄り(いま使っている様式の位置)
  // 1列では ＭＳ 明朝で折り返すため、2列に広げて右寄せにする
  put(ws, r, 5, r, 7, '担当者氏名', { align: 'right', indent: 1 });
  put(ws, r, 8, r, 10, inspectorLine(c.inspectors[0]), { align: 'center' });
  for (let col = 8; col <= 10; col++) ws.getCell(r, col).border = { bottom: thin };
  h(r, 20);

  for (const [row, pt] of heights) ws.getRow(row).height = pt;
}

/** 1 → 1 (全角) */
function toZenkaku(n: number): string {
  return String(n).replace(/[0-9]/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0));
}
