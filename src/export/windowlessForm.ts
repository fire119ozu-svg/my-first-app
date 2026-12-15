/**
 * 普通階・無窓階算定書(利用者から受け取った様式の Excel を再現。2026年12月12日、利用者の指示)。
 *
 * 有効開口部を記録した階ごとに1シート(開口部の表は15行。超える場合は続きのシートに分ける)。
 * 列幅・行の高さ・結合・罫線・字体(ＭＳ Ｐゴシック)は原本の Excel のとおり(原本はリポジトリに入れない)。
 * アプリに記録の無い欄(建具記号・ガラス種別、厚さ)は空欄。床からの高さは入力した値(cm)をmで書く。
 * 判定の「普通・無窓」は、※消防機関判定の欄の当てはまるほうを丸(図形)で囲む(利用者の指示)。
 */
import type ExcelJS from 'exceljs';
import { floorLabel } from '../logic/floors';
import { buildingName } from '../logic/inspectionCase';
import { effectiveSize, isEffectiveOpening, isLargeOpening, isMeasured, judgeRecord, openingKindShort, openingPlace } from '../logic/openings';
import type { InspectionCase, OpeningFloorRecord, WindowOpening } from '../types/inspection';
import { circleText, P_GOTHIC_NARROW } from './shapes';

type Worksheet = ExcelJS.Worksheet;
type Border = Partial<ExcelJS.Border>;

const FONT = 'ＭＳ Ｐゴシック';
/** 開口部の表の行数(原本のとおり) */
export const ROWS_PER_SHEET = 15;
const TABLE_TOP = 18;

const thin: Border = { style: 'thin', color: { argb: 'FF000000' } };
const medium: Border = { style: 'medium', color: { argb: 'FF000000' } };
const dotted: Border = { style: 'dotted', color: { argb: 'FF000000' } };

/**
 * 列幅。原本の値(A〜F=2.7、G=4.9、H〜N=2.7、O=3.5、P〜AD=2.7、AE=4.2)は既定の字体が游ゴシック11(数字の幅8px)での値。
 * 書き出すブックの既定は Calibri 11(7px)なので、同じピクセル幅になるよう換算する
 */
function columnWidth(c: number): number {
  const original = c === 7 ? 4.8984375 : c === 15 ? 3.5 : c === 31 ? 4.19921875 : 2.69921875;
  const px = Math.trunc(((256 * original + Math.trunc(128 / 8)) / 256) * 8);
  return px / 7;
}

/** 表の列(開始列・終了列) */
const TABLE_COLS: [number, number][] = [
  [1, 2], // 建具記号
  [3, 5], // 開口部の位置
  [6, 8], // 床からの高さ
  [9, 15], // 幅×高さ
  [16, 19], // 開口部面積小計
  [20, 24], // 開口部種別
  [25, 30], // ガラス種別、厚さ
];

interface CellOpts {
  size?: number;
  bold?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  numFmt?: string;
}

function put(ws: Worksheet, r1: number, c1: number, r2: number, c2: number, value: string | number, o: CellOpts = {}) {
  if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2);
  const cell = ws.getCell(r1, c1);
  cell.value = value;
  cell.font = { name: FONT, size: o.size ?? 9, bold: o.bold };
  cell.alignment = { horizontal: o.align, vertical: o.valign ?? 'middle', wrapText: o.wrap };
  if (o.numFmt) cell.numFmt = o.numFmt;
}

/** 罫線を足す(既にある線は残す) */
function addBorder(ws: Worksheet, r: number, c: number, b: Partial<ExcelJS.Borders>) {
  const cell = ws.getCell(r, c);
  cell.border = { ...cell.border, ...b };
}

/** 範囲の外周に罫線 */
function frame(ws: Worksheet, r1: number, c1: number, r2: number, c2: number, line: Border) {
  for (let c = c1; c <= c2; c++) {
    addBorder(ws, r1, c, { top: line });
    addBorder(ws, r2, c, { bottom: line });
  }
  for (let r = r1; r <= r2; r++) {
    addBorder(ws, r, c1, { left: line });
    addBorder(ws, r, c2, { right: line });
  }
}

const m2 = (cm2: number) => Math.round(cm2 / 100) / 100;
const meter = (cm: number) => (cm / 100).toFixed(2);

/** 表の1行分(位置・幅×高さ・小計・種別) */
export function openingRow(o: WindowOpening): { place: string; sill: string; size: string; subtotal: number | ''; kind: string } {
  const kind = openingKindShort(o.kind);
  const place = openingPlace(o);
  const sill = o.sillHeight === undefined ? '' : meter(o.sillHeight);
  if (!isMeasured(o)) return { place, sill, size: `寸法未入力${o.count > 1 ? `(${o.count}箇所)` : ''}`, subtotal: '', kind };
  const eff = effectiveSize(o);
  const lines = [`${meter(o.width)}×${meter(o.height)}${o.count > 1 ? `×${o.count}箇所` : ''}`];
  if (o.kind === 'sliding') lines.push(`(有効 ${meter(eff.width)}×${meter(eff.height)})`);
  if (!isEffectiveOpening(o)) lines.push('(50cmの円が内接せず)');
  return {
    place,
    sill,
    size: lines.join('\n'),
    subtotal: isEffectiveOpening(o) ? m2(eff.width * eff.height * o.count) : 0,
    kind: isLargeOpening(o) ? `${kind}\n(大型開口部)` : kind,
  };
}

function sheetName(wb: ExcelJS.Workbook, base: string): string {
  const clean = base.replace(/[\\/?*[\]:]/g, '').slice(0, 31);
  let name = clean;
  for (let i = 2; wb.worksheets.some((w) => w.name === name); i++) {
    const suffix = `_${i}`;
    name = clean.slice(0, 31 - suffix.length) + suffix;
  }
  return name;
}

/** 計算結果の欄に書けない判定の補足(大型開口部の数・寸法未入力など) */
export function judgementNotes(rec: OpeningFloorRecord): string[] {
  const j = judgeRecord(rec);
  const enoughArea = j.requiredArea !== null && rec.floorArea !== undefined && j.effectiveArea * 30 > rec.floorArea;
  return [
    j.largeRequired
      ? `大型開口部(直径1ｍ以上の円が内接、又は幅75cm以上かつ高さ1.2ｍ以上):${j.largeCount}箇所(必要 ${j.largeRequired}箇所以上)`
      : '',
    j.result === 'windowless' && enoughArea ? '有効開口部面積は足りているが、大型開口部が不足のため無窓階' : '',
    j.unmeasured ? `寸法未入力の${j.unmeasured}箇所は計算に含まず(暫定)` : '',
    rec.floorArea === undefined ? '階床面積が未入力のため判定していない' : '',
  ].filter(Boolean);
}

function addSheet(
  wb: ExcelJS.Workbook,
  c: InspectionCase,
  rec: OpeningFloorRecord,
  bName: string | null,
  openings: WindowOpening[],
  page: number,
) {
  const base = `算定書 ${bName ? `${bName} ` : ''}${floorLabel(rec.floor)}${page > 1 ? ` その${page}` : ''}`;
  const ws = wb.addWorksheet(sheetName(wb, base));
  for (let col = 1; col <= 31; col++) ws.getColumn(col).width = columnWidth(col);
  for (let r = 1; r <= 52; r++) ws.getRow(r).height = r === 48 ? 9.75 : 15;
  ws.pageSetup = {
    paperSize: 9,
    orientation: 'portrait',
    // 原本は拡大縮小なし。原本のままだと右端が用紙をはみ出す環境があるため1ページに合わせる
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
    margins: { left: 0.53, right: 0.19, top: 0.71, bottom: 0.57, header: 0.512, footer: 0.512 },
    printArea: 'A1:AE52',
  };

  // 標題・防火対象物
  put(ws, 2, 1, 3, 31, '普通階・無窓階算定書', { size: 14, bold: true, align: 'center' });
  put(ws, 6, 2, 8, 6, '防火対象物', { align: 'right' });
  put(ws, 6, 7, 6, 7, '名称', { align: 'right' });
  put(ws, 8, 7, 8, 7, '所在地', { align: 'right' });
  put(ws, 5, 8, 6, 18, [c.site.name, bName].filter(Boolean).join('　'), { size: 10, valign: 'bottom', align: 'left' });
  put(ws, 7, 8, 8, 18, c.site.address, { size: 10, valign: 'bottom', align: 'left' });
  for (let col = 8; col <= 18; col++) {
    addBorder(ws, 6, col, { bottom: thin });
    addBorder(ws, 8, col, { bottom: thin });
  }
  // 作成日(検査日。原本の「R　年　月　日」の空欄に数字)・作成者(検査員の1人目)
  const date = c.inspectionDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  put(ws, 6, 22, 6, 23, date ? `R${Number(date[1]) - 2018}` : 'R　', { align: 'right' });
  put(ws, 6, 24, 6, 24, '年');
  put(ws, 6, 25, 6, 25, date ? Number(date[2]) : '', { align: 'center' });
  put(ws, 6, 26, 6, 26, '月');
  put(ws, 6, 27, 6, 27, date ? Number(date[3]) : '', { align: 'center' });
  put(ws, 6, 28, 6, 28, '日　');
  put(ws, 6, 29, 6, 29, '作成');
  put(ws, 8, 22, 8, 22, '作成者　　');
  put(ws, 8, 24, 8, 24, '氏　名');
  put(ws, 7, 26, 8, 29, c.inspectors[0]?.name ?? '', { size: 10, align: 'left', valign: 'bottom' });

  // 階・計算結果
  const j = judgeRecord(rec);
  put(ws, 10, 2, 10, 5, `（　　${rec.floor}　階）`);
  put(ws, 11, 1, 11, 6, '階床面積（Ａ）', { align: 'center' });
  put(ws, 11, 7, 11, 12, '必要開口部面積（Ａ/３０）', { align: 'center' });
  put(ws, 11, 13, 11, 17, '有効開口部面積合計');
  put(ws, 11, 18, 12, 22, '計算結果', { align: 'center' });
  put(ws, 11, 23, 12, 26, '※消防機関判定', { size: 8, align: 'center' });
  const fmt = '#,##0.00';
  put(ws, 12, 1, 14, 5, rec.floorArea ?? '', { size: 10, align: 'right', valign: 'bottom', numFmt: fmt });
  put(ws, 12, 7, 14, 11, j.requiredArea ?? '', { size: 10, align: 'right', valign: 'bottom', numFmt: fmt });
  put(ws, 12, 13, 14, 16, j.effectiveArea, { size: 10, align: 'right', valign: 'bottom', numFmt: fmt });
  put(ws, 14, 6, 14, 6, '㎡', { align: 'right' });
  put(ws, 14, 12, 14, 12, '㎡');
  put(ws, 14, 17, 14, 17, '㎡');
  put(ws, 13, 18, 14, 22, '普通　・　無窓', { align: 'center' });
  put(ws, 13, 23, 14, 26, '普通　・　無窓', { align: 'center' });
  // 丸は※消防機関判定の欄に付ける(利用者の指示:2026年12月12日)
  if (j.result) circleText(ws, 13, 23, 14, 26, j.result === 'normal' ? '普通' : '無窓', P_GOTHIC_NARROW);
  for (const col of [6, 12, 17, 22]) for (let r = 11; r <= 14; r++) addBorder(ws, r, col, { right: thin });
  frame(ws, 11, 1, 14, 26, medium);

  // 判定の補足(様式に欄が無いため、表の上の空いた行に小さく)
  const notes = judgementNotes(rec);
  if (notes.length) put(ws, 15, 1, 15, 31, notes.join('　'), { size: 7, valign: 'middle', wrap: true });

  // 開口部の表
  put(ws, 16, 1, 17, 2, '建具記号', { size: 8, align: 'center' });
  put(ws, 16, 3, 17, 5, '開口部の位置', { size: 8, align: 'center', wrap: true });
  put(ws, 16, 6, 16, 8, '床からの', { align: 'center' });
  put(ws, 17, 6, 17, 8, '高さ（ｍ）', { align: 'center' });
  put(ws, 16, 9, 17, 15, '幅（ｍ）×高さ（ｍ）', { align: 'center' });
  put(ws, 16, 16, 16, 19, '開口部面積', { align: 'center' });
  put(ws, 17, 16, 17, 19, '小計　　（㎡）', { align: 'center' });
  put(ws, 16, 20, 16, 24, '開口部種別', { align: 'center' });
  put(ws, 17, 20, 17, 24, '(ＦＩＸ，引き違い　等)', { align: 'center' });
  put(ws, 16, 25, 17, 30, 'ガラス種別，厚さ(ｍｍ)', { align: 'center' });
  for (let i = 0; i < ROWS_PER_SHEET; i++) {
    const r = TABLE_TOP + i * 2;
    const o = openings[i];
    for (const [c1, c2] of TABLE_COLS) ws.mergeCells(r, c1, r + 1, c2);
    if (o) {
      const row = openingRow(o);
      put(ws, r, 3, r, 3, row.place, { size: 8, align: 'center', wrap: true });
      put(ws, r, 6, r, 6, row.sill, { size: 9, align: 'center' });
      const lines = row.size.split('\n').length;
      put(ws, r, 9, r, 9, row.size, { size: lines >= 3 ? 7 : lines === 2 ? 8 : 9, align: 'center', wrap: true });
      put(ws, r, 16, r, 16, row.subtotal, { size: 9, align: 'right', numFmt: row.subtotal === '' ? undefined : fmt });
      put(ws, r, 20, r, 20, row.kind, { size: 8, align: 'center', wrap: true });
    }
    // 行の区切りは点線
    if (i > 0) for (let col = 1; col <= 30; col++) addBorder(ws, r, col, { top: dotted });
  }
  for (let col = 1; col <= 30; col++) addBorder(ws, TABLE_TOP, col, { top: thin });
  for (const [c1] of TABLE_COLS.slice(1)) for (let r = 16; r <= 47; r++) addBorder(ws, r, c1, { left: thin });
  frame(ws, 16, 1, 47, 30, thin);

  // 備考(原本のとおり)
  put(ws, 49, 1, 49, 2, '備　考', { align: 'center' });
  [
    '１　この計算書は，消防法第７条調査票に添付すること。',
    '２　計算については、階ごとにすること。',
    '３　計算書には、建具配置図及び建具表を添付すること。',
    '４　※印の欄は記入しないこと。',
  ].forEach((t, i) => put(ws, 49 + i, 4, 49 + i, 4, t, { align: 'left' }));
}

/** 有効開口部を記録した階ごとに、普通階・無窓階算定書のシートを追加する */
export function addWindowlessForms(wb: ExcelJS.Workbook, c: InspectionCase) {
  const multi = c.buildings.length > 1;
  c.buildings.forEach((b, i) => {
    for (const rec of b.openingRecords ?? []) {
      const pages = Math.max(1, Math.ceil(rec.openings.length / ROWS_PER_SHEET));
      for (let p = 0; p < pages; p++) {
        const chunk = rec.openings.slice(p * ROWS_PER_SHEET, (p + 1) * ROWS_PER_SHEET);
        addSheet(wb, c, rec, multi ? buildingName(b, i) : null, chunk, p + 1);
      }
    }
  });
}
