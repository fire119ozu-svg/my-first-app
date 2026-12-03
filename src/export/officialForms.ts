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
import { getChecklistItem } from '../data/checklistItems';
import { instructionFor } from '../data/instructions';
import { buildingName, checklistOf, entryKey, formatInspector } from '../logic/inspectionCase';
import type { BuildingInfo, ChecklistItem, InspectionCase, PersonInfo } from '../types/inspection';
import { estimateLines } from './format';
import { formatCitation, formatPhone, stationOf, toOfficialDigits, toWareki } from './officialFormat';

type Worksheet = ExcelJS.Worksheet;

/** 様式の字体(Windows の Excel の表記。全角のＭＳ+半角スペース) */
const FONT = 'ＭＳ 明朝';
/** A4縦に収まる10列のグリッド(1列 ≒ 半角8.6文字) */
const COLS = 10;
const COL_WIDTH = 8.6;
const LINE = 16;
/** 通知年月日・発送番号(手書き用の空欄)。同じ文字数にして位置をそろえる */
const DATE_LINE = '令和　　年　　月　　日';
const NUMBER_LINE = '防第　　　　　　　　号';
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
export interface Finding {
  no: number;
  building: BuildingInfo;
  bIndex: number;
  item: ChecklistItem;
  memo: string;
  /** 指導文(選んだ文。未選択なら標準の指導文) */
  instructions: string[];
}

/** 選んだ指導文(空・空白のみの文は除く)。1つも無ければ標準の指導文 */
export function selectedInstructions(selected: string[] | undefined, itemId: string, building: BuildingInfo): string[] {
  const list = (selected ?? []).map((t) => t.trim()).filter(Boolean);
  return list.length ? list : [instructionFor(itemId, building)].filter(Boolean);
}

/** 判定「否」の項目を棟の順・項目の順に通し番号で並べる */
export function collectFindings(c: InspectionCase): Finding[] {
  let no = 0;
  return c.buildings.flatMap((building, bIndex) =>
    checklistOf(c, building.id)
      .filter((id) => c.entries[entryKey(building.id, id)]?.result === 'nonCompliant')
      .map((id) => getChecklistItem(id))
      .filter((i): i is ChecklistItem => i !== undefined)
      .map((item) => ({
        no: ++no,
        building,
        bIndex,
        item,
        memo: c.entries[entryKey(building.id, item.id)]?.memo.trim() ?? '',
        instructions: selectedInstructions(c.entries[entryKey(building.id, item.id)]?.instructions, item.id, building),
      })),
  );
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

/** 文章の行数(結合幅 cols 列ぶん) */
const linesOf = (text: string, cols: number) => estimateLines(text, cols * COL_WIDTH * 0.95);

/** 「○○株式会社 代表取締役 ○○○○」 */
function personLine(p: PersonInfo | undefined): string {
  return p ? [p.org ?? '', p.title, p.name].map((x) => x.trim()).filter(Boolean).join(' ') : '';
}

/** 決裁欄の項目(左から) */
export const APPROVAL_ROLES = ['係', '主任', '係長', '統括', '副所長', '署長'];

/**
 * 決裁欄:用紙の最上部、様式番号の上(1〜6列目)。1行目に項目名、2行目(約1.5cm)を押印欄にする。
 * 交付用でも同じ行の高さを空けておき、2枚で各欄の位置をそろえる
 */
function addApprovalBox(ws: Worksheet) {
  APPROVAL_ROLES.forEach((role, i) => {
    const col = 1 + i;
    put(ws, 1, col, 1, col, role, { align: 'center', border: true, size: 9, line: light });
    put(ws, 2, col, 2, col, '', { border: true, line: light });
  });
}

/** 押印欄の高さ(pt)。約1.5cm */
const STAMP_HEIGHT = 42;
/** 査察結果通知書の本文枠の高さ(pt)。いま使っている様式と同じく、文の下に2〜3行ぶんの余白 */
const BODY_FRAME = 118;

// ---------------------------------------------------------------------------
// 様式第4号・第4号の2 査察結果通知書
// 指導事項がある場合は様式第4号、無い場合は様式第4号の2(本文以外は同じ)
// ---------------------------------------------------------------------------

export function addNoticeSheet(
  wb: ExcelJS.Workbook,
  c: InspectionCase,
  hasFindings: boolean,
  { approval = false }: { approval?: boolean } = {},
) {
  const ws = wb.addWorksheet(approval ? '査察結果通知書(決裁用)' : '査察結果通知書');
  // 横幅は他の様式と同じ(10列・左右の余白0.7/0.6インチ)、1ページに合わせて印刷。上は決裁欄の分だけ詰める。
  // (枠を狭めて原本の右余白に合わせた版は、職場のPCで横幅が小さすぎたため戻した。利用者の指示)
  setup(ws, { top: 0.5, bottom: 0.5 });
  ws.pageSetup.fitToHeight = 1;
  // 交付用と決裁用は同じ行構成(決裁用は1〜2行目に決裁欄を置くだけ)
  if (approval) addApprovalBox(ws);
  const site = c.site;
  const rep = site.representative;
  const lead = c.inspectors[0];
  const department = c.office?.department ?? '';
  const station = stationOf(department) || '○○消防署';
  const date = toWareki(c.inspectionDate);
  const line = light;

  put(ws, 4, 1, 4, 4, hasFindings ? '様式第4号' : '様式第4号の2');
  // 発送番号と日付は同じ文字数にして、左右の端をそろえる
  put(ws, 5, 7, 5, 10, NUMBER_LINE, { align: 'right', indent: 1 });
  put(ws, 6, 7, 6, 10, DATE_LINE, { align: 'right', indent: 1 });

  // 名宛人(関係者)
  put(ws, 8, 1, 8, 6, site.address);
  put(ws, 9, 1, 9, 6, rep?.org ?? '');
  put(ws, 10, 1, 10, 6, `${[rep?.title ?? '', rep?.name ?? ''].filter(Boolean).join('　')}　　様`);

  // 発信者(査察員:主担当者又は階級上位者の1名=検査員の1人目)。
  // 見出しの頭を標題「査察結果通知書」の「通」の位置にそろえる(6列目の頭から全角2字ぶん右。利用者の指示)
  const indentToTsu = '　　';
  put(ws, 12, 6, 12, 10, `${indentToTsu}所　属　${department}`);
  put(ws, 13, 6, 13, 10, `${indentToTsu}査察員　${lead ? formatInspector(lead).replace(' ', '　') : ''}`);

  put(ws, 15, 1, 15, 10, '査　察　結　果　通　知　書', { align: 'center', bold: true, size: 11 });

  // 見出しの右に1字あけて続ける(見出しはいずれも3字分なので値の頭がそろう)
  const witness = personLine(site.witness);
  put(ws, 17, 1, 17, 10, `所在地　${site.address}`);
  put(ws, 18, 1, 18, 10, `名　称　${site.name}`);
  put(ws, 19, 1, 19, 10, `立会者　${witness ? `${witness}　様` : ''}`);

  // 本文
  const body = hasFindings
    ? `　上記対象物は${date}消防法第４条により立入検査を実施したところ、別紙のとおり火災予防上の不備事項があるので、是正するよう指導します。\n` +
      `　なお、この指導事項については通知書受領後20日以内に別添の改善計画・結果報告書に改善内容を記入し、${station}に提出してください。`
    : `　上記対象物は${date}消防法第４条により立入検査を実施したところ、特に火災予防上の不備事項がなかったので通知します。`;
  put(ws, 21, 1, 21, 10, body, { valign: 'top', border: true, indent: 1, line });

  // 問い合わせ先・受領欄
  // 「(注) お問い合わせ先」は枠の左上、消防署名・TELは枠の中央に配置する(枠は1つ)
  put(ws, 22, 1, 22, 5, '(注)　お問い合わせ先', { valign: 'top', indent: 1 });
  put(ws, 23, 1, 24, 5, `${station}\nＴＥＬ　${formatPhone(c.office?.phone ?? '')}`, { align: 'center', valign: 'middle' });
  box(ws, 22, 1, 24, 5, line);
  put(ws, 22, 6, 22, 7, '受領年月日', { align: 'center', border: true, line });
  put(ws, 22, 8, 22, 10, '年　　月　　日', { align: 'right', border: true, indent: 1, line });
  put(ws, 23, 6, 24, 7, '受領者氏名', { align: 'center', border: true, line });
  put(ws, 23, 8, 24, 10, '', { border: true, line });

  // 備考
  put(ws, 25, 1, 27, 1, '備\n考', { align: 'center', valign: 'middle', border: true, line });
  put(ws, 25, 2, 27, 10, '', { border: true, line });

  // 行の高さ(pt)。いま使っている様式の印刷位置に合わせる(用紙の下部は余白のまま)
  const heights: [row: number, pt: number][] = [
    [1, 16], // 決裁欄の項目名
    [2, STAMP_HEIGHT], // 押印欄
    [3, 18], // 決裁欄と様式番号の間(1行空ける)
    [4, 14], // 様式番号
    [5, 16], // 発送番号
    [6, 16], // 日付
    [7, 4],
    [8, 18], // 宛名
    [9, 18],
    [10, 18],
    [11, 12],
    [12, 18], // 所属
    [13, 18], // 査察員
    [14, 16],
    [15, 24], // 標題
    [16, 17],
    [17, 18], // 所在地
    [18, 18], // 名称
    [19, 18], // 立会者
    [20, 13],
    // 本文枠(文の下に余白を残す。長い場合は広げる)
    [21, Math.max(BODY_FRAME, linesOf(body, 9.5) * LINE + 8)],
    [22, 28], // 受領年月日
    [23, 16], // 受領者氏名(2行分)
    [24, 16],
    [25, 30], // 備考
    [26, 30],
    [27, 30],
  ];
  for (const [row, pt] of heights) ws.getRow(row).height = pt;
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
  const line = (text: string, indent = 0) => {
    // 枠線から離すため Excel の字下げ1、さらに段落ごとに全角空白で字下げ
    put(ws, r, 1, r, 10, `${'　'.repeat(indent)}${text}`, { valign: 'top', indent: 1 });
    height(ws, r, linesOf(`${'　'.repeat(indent)}${text}`, 9.5));
    r++;
  };
  const blank = () => {
    ws.getRow(r).height = 8;
    r++;
  };

  let current: BuildingInfo | null = null;
  for (const f of findings) {
    if (f.building !== current) {
      current = f.building;
      if (r > 5) blank();
      // 棟の表示(1棟のみの場合は対象物名称)
      line(`棟　：　${multi ? buildingName(f.building, f.bIndex) : c.site.name}`);
      blank();
    }
    line(`${toZenkaku(f.no)}　${f.item.title}について(${formatCitation(f.item.legalBasis)})`, 0);
    // 改行を含む文(例:「下記の方法」に続く(イ)(ロ))は行ごとに字下げする
    for (const text of f.instructions) for (const para of text.split('\n')) line(para, 2);
    if (f.memo) line(`(${f.memo})`, 1);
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
    ['社名・職・氏名', rep?.org ?? '', 1, 17],
    ['', [rep?.title ?? '', rep?.name ?? ''].filter(Boolean).join('　'), 1, 17],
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
    put(ws, r, 2, r + 1, 4, x.title, { valign: 'top', border: true, size: fit(x.title).size });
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
  put(ws, r, 8, r, 10, c.inspectors[0] ? formatInspector(c.inspectors[0]).replace(' ', '　') : '', { align: 'center' });
  for (let col = 8; col <= 10; col++) ws.getCell(r, col).border = { bottom: thin };
  h(r, 20);

  for (const [row, pt] of heights) ws.getRow(row).height = pt;
}

/** 1 → 1 (全角) */
function toZenkaku(n: number): string {
  return String(n).replace(/[0-9]/g, (d) => String.fromCharCode(d.charCodeAt(0) + 0xfee0));
}
