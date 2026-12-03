/**
 * 防火対象物台帳の枠(列幅・行の高さ・結合・罫線・字体・固定の文字)を再現する。
 *
 * ledgerLayout.json は、利用者から受け取った台帳の Excel ファイルから枠の情報だけを取り出したもの
 * (原本のファイルそのものはリポジトリに入れない)。台帳の様式が変わったときは取り出し直す。
 */
import type ExcelJS from 'exceljs';
import layoutJson from './ledgerLayout.json';

type Worksheet = ExcelJS.Worksheet;

/** 書式。f=[字体, 大きさ, 太字(1)]、a=配置、b=罫線(上下左右)、fill=塗りつぶし(RGB) */
export interface LayoutStyle {
  f?: (string | number)[];
  u?: number;
  a?: { h?: string; v?: string; w?: number; s?: number; i?: number; r?: number };
  b?: { t?: string; b?: string; l?: string; r?: string };
  fill?: string;
}

export interface SheetLayout {
  /** 列幅(文字数) */
  cols: number[];
  /** 行番号 → 高さ(pt) */
  rows: Record<string, number>;
  /** 既定の行の高さ(pt) */
  dr: number;
  /** 結合 [行1, 列1, 行2, 列2] */
  merges: number[][];
  /** 文字のあるセル [行, 列, 書式番号, 値] */
  cells: [number, number, number, string | number][];
  /** 罫線だけのセル [行, 列1, 列2, 書式番号](同じ書式が続く範囲) */
  runs: number[][];
  /** 文字ごとに字体が違うセル [行, 列, [[開始位置, 字体名, 大きさ, 太字?], ...]](○を16pt、狭い欄の縦書きを8ptなど) */
  rich?: [number, number, [number, string, number, number?][]][];
  margins: { left: number; right: number; top: number; bottom: number; header: number; footer: number };
}

export type LayoutKey = 'omote' | 'ura' | 'tobetsu' | 'hourei1' | 'hourei2' | 'jourei1' | 'jourei2' | 'tenant';

const layout = layoutJson as unknown as { styles: LayoutStyle[]; sheets: Record<LayoutKey, SheetLayout> };

/** xls の文字の向き(0〜90:左回り、91〜180:右回り、255:縦書き)を ExcelJS の値に */
function rotation(r: number): number | 'vertical' {
  if (r === 255) return 'vertical';
  return r > 90 ? 90 - r : r;
}

function applyStyle(cell: ExcelJS.Cell, s: LayoutStyle) {
  // 結合したセルは ExcelJS が書式のオブジェクトを共有しているため、セルごとに新しいオブジェクトにする
  // (共有のままだと、あるセルの罫線が結合範囲の全セルの罫線を上書きする)
  cell.style = {};
  if (s.f) {
    const [name, size, bold] = s.f;
    cell.font = { name: String(name), size: Number(size), bold: bold === 1, ...(s.u ? { underline: true } : {}) };
  }
  if (s.a) {
    const a = s.a;
    cell.alignment = {
      ...(a.h ? { horizontal: a.h as ExcelJS.Alignment['horizontal'] } : {}),
      vertical: (a.v ?? 'bottom') as ExcelJS.Alignment['vertical'],
      ...(a.w ? { wrapText: true } : {}),
      ...(a.s ? { shrinkToFit: true } : {}),
      ...(a.i ? { indent: a.i } : {}),
      ...(a.r ? { textRotation: rotation(a.r) } : {}),
    };
  } else if (s.f) {
    cell.alignment = { vertical: 'bottom' };
  }
  if (s.b) {
    const line = (style?: string) => (style ? { style: style as ExcelJS.BorderStyle, color: { argb: 'FF000000' } } : undefined);
    cell.border = {
      ...(s.b.t ? { top: line(s.b.t) } : {}),
      ...(s.b.b ? { bottom: line(s.b.b) } : {}),
      ...(s.b.l ? { left: line(s.b.l) } : {}),
      ...(s.b.r ? { right: line(s.b.r) } : {}),
    };
  }
  if (s.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${s.fill}` } };
}

/** 列番号(1始まり)→ 列名(A, B, …, AA) */
function colLetter(n: number): string {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** 台帳の枠のシートを作る(1ページに収めて印刷) */
export function addLayoutSheet(wb: ExcelJS.Workbook, key: LayoutKey, name: string): Worksheet {
  const l = layout.sheets[key];
  // 枠の範囲(罫線・文字のある範囲)。原本には枠の右外に空の結合セルがあり、
  // 残すと Excel が印刷範囲に含めて1ページに合わせるときに縮む(台帳裏・法令で約75%)ため、枠の外の結合は作らない
  const lastCol = Math.max(...l.runs.map((r) => r[2]), ...l.cells.map((c) => c[1]));
  const merges = l.merges.filter((m) => m[3] <= lastCol);
  const lastRow = Math.max(...l.runs.map((r) => r[0]), ...l.cells.map((c) => c[0]), ...merges.map((m) => m[2]));
  const ws = wb.addWorksheet(name, {
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      horizontalCentered: false,
      margins: l.margins,
      printArea: `A1:${colLetter(lastCol)}${lastRow}`,
    },
    properties: { defaultRowHeight: l.dr },
  });
  ws.columns = l.cols.map((width) => ({ width }));
  for (const [r, h] of Object.entries(l.rows)) ws.getRow(Number(r)).height = h;
  // 結合は書式より先に(ExcelJS は結合時に左上のセルの書式を範囲全体へ写すため、罫線が崩れる)
  for (const [r1, c1, r2, c2] of merges) ws.mergeCells(r1, c1, r2, c2);
  for (const [r, c1, c2, st] of l.runs) {
    for (let c = c1; c <= c2; c++) applyStyle(ws.getCell(r, c), layout.styles[st]);
  }
  const isMaster = new Set(merges.map(([r, c]) => `${r},${c}`));
  const inMerge = (r: number, c: number) =>
    merges.some(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && c >= c1 && c <= c2);
  for (const [r, c, st, v] of l.cells) {
    const cell = ws.getCell(r, c);
    applyStyle(cell, layout.styles[st]);
    // 結合範囲の左上以外の値は Excel でも表示されないので書かない(書くと左上の値を上書きする)
    if (isMaster.has(`${r},${c}`) || !inMerge(r, c)) cell.value = v;
  }
  for (const [r, c, parts] of l.rich ?? []) {
    const cell = ws.getCell(r, c);
    if (typeof cell.value === 'string') cell.value = { richText: richRuns(cell.value, cell.font, parts) };
  }
  return ws;
}

/** 原本の文字ごとの字体を ExcelJS の richText に(最初の区切りより前はセルの字体) */
function richRuns(
  text: string,
  base: Partial<ExcelJS.Font> | undefined,
  parts: [number, string, number, number?][],
): ExcelJS.RichText[] {
  const out: ExcelJS.RichText[] = [];
  if (parts.length && parts[0][0] > 0) out.push({ text: text.slice(0, parts[0][0]), font: { ...base } });
  parts.forEach(([pos, name, size, bold], i) => {
    const end = i + 1 < parts.length ? parts[i + 1][0] : text.length;
    const t = text.slice(pos, end);
    if (t) out.push({ text: t, font: { ...base, name, size, bold: bold === 1 } });
  });
  return out;
}

/** 結合範囲の左上に値を書く(書式は枠のまま) */
export function put(ws: Worksheet, addr: string, value: string | number | undefined | null) {
  if (value === undefined || value === null || value === '') return;
  const cell = ws.getCell(addr);
  cell.value = value;
  if (!cell.font?.name) cell.font = { ...cell.font, name: 'ＭＳ 明朝' };
}

/** 欄の字体の大きさ・配置を変えて値を書く(長い文字を欄に収める) */
export function putFit(
  ws: Worksheet,
  addr: string,
  value: string | number | undefined | null,
  opts: { size?: number; horizontal?: ExcelJS.Alignment['horizontal']; wrap?: boolean; shrink?: boolean } = {},
) {
  if (value === undefined || value === null || value === '') return;
  const cell = ws.getCell(addr);
  cell.value = value;
  cell.font = { name: 'ＭＳ 明朝', ...cell.font, ...(opts.size ? { size: opts.size } : {}) };
  cell.alignment = {
    ...cell.alignment,
    vertical: 'middle',
    ...(opts.horizontal ? { horizontal: opts.horizontal } : {}),
    ...(opts.wrap ? { wrapText: true } : {}),
    ...(opts.shrink ? { shrinkToFit: true, wrapText: false } : {}),
  };
}
