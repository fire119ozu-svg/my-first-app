/**
 * 様式の選択肢(「該・非」「耐火・準耐火・その他」など)を丸で囲む図形。
 *
 * ExcelJS には図形を描く機能が無いため、丸の位置をシートに登録しておき(`circleText`)、
 * xlsx を書き出した後に図形(楕円)の XML をファイルへ書き足す(`addShapes`)。
 * 丸の位置は、セルの列幅・行の高さと文字の幅(ＭＳ 明朝:全角=文字の大きさ、半角=その半分)から計算する。
 */
import type ExcelJS from 'exceljs';

type Worksheet = ExcelJS.Worksheet;

/** 図形の位置(列・行は0始まり、オフセットは EMU) */
interface Anchor {
  col: number;
  colOff: number;
  row: number;
  rowOff: number;
}

interface Ellipse {
  from: Anchor;
  to: Anchor;
  /** シートの左上からの位置と大きさ(EMU) */
  x: number;
  y: number;
  cx: number;
  cy: number;
}

const EMU_PER_PX = 9525;
/** 標準の字体(ExcelJS の既定:Calibri 11)の数字の幅(px)。列幅の換算に使う */
const MDW = 7;

const registry = new WeakMap<ExcelJS.Workbook, Map<string, Ellipse[]>>();

function colPx(ws: Worksheet, c: number): number {
  const w = ws.getColumn(c).width ?? 9.140625;
  return Math.trunc(((256 * w + Math.trunc(128 / MDW)) / 256) * MDW);
}

function rowPx(ws: Worksheet, r: number): number {
  const h = ws.getRow(r).height ?? ws.properties.defaultRowHeight ?? 15;
  return (h * 96) / 72;
}

/** 全角を1、半角を0.5とした文字の幅 */
function textEm(text: string, narrow: Record<string, number> = {}): number {
  let em = 0;
  for (const ch of text) em += narrow[ch] ?? (/[\x20-\x7e｡-ﾟ]/.test(ch) ? 0.5 : 1);
  return em;
}

/**
 * ＭＳ Ｐゴシック(プロポーショナル)で全角より狭く表示される文字の幅(全角=1)。
 * 普通階・無窓階算定書の「普通　・　無窓」を職場のPCの Excel で測った値。
 * 0.7(2026年12月12日)では丸がやや左に寄ったため、2026年12月21日の写真で測り直した
 * (「普通　・　無窓」全体が全角約5.67字=空白・中点が各約0.55字)
 */
export const P_GOTHIC_NARROW: Record<string, number> = { '　': 0.55, '・': 0.55 };

/** シートの左上からの位置(px)を、列・行とオフセットに直す */
function toAnchor(ws: Worksheet, x: number, y: number): Anchor {
  let col = 1;
  let left = 0;
  while (left + colPx(ws, col) <= x && col < 16384) left += colPx(ws, col++);
  let row = 1;
  let top = 0;
  while (top + rowPx(ws, row) <= y && row < 1048576) top += rowPx(ws, row++);
  return {
    col: col - 1,
    colOff: Math.round((x - left) * EMU_PER_PX),
    row: row - 1,
    rowOff: Math.round((y - top) * EMU_PER_PX),
  };
}

/**
 * 結合範囲(r1,c1〜r2,c2)に書かれた文字のうち、target の部分を丸で囲む。
 * 文字は範囲の中央にそろえてある前提(左・右ぞろえにも対応)。target が見つからなければ何もしない。
 */
export function circleText(
  ws: Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  target: string,
  /** 全角より狭い文字の幅(プロポーショナルの字体用。省略時はＭＳ 明朝=全角はすべて1) */
  narrow: Record<string, number> = {},
) {
  const cell = ws.getCell(r1, c1);
  const text = String(cell.value ?? '');
  const at = text.indexOf(target);
  if (at < 0 || !target) return;
  const size = cell.font?.size ?? 11;
  const em = (size * 96) / 72;

  let x0 = 0;
  for (let c = 1; c < c1; c++) x0 += colPx(ws, c);
  let width = 0;
  for (let c = c1; c <= c2; c++) width += colPx(ws, c);
  let y0 = 0;
  for (let r = 1; r < r1; r++) y0 += rowPx(ws, r);
  let height = 0;
  for (let r = r1; r <= r2; r++) height += rowPx(ws, r);

  const textW = textEm(text, narrow) * em;
  const h = cell.alignment?.horizontal;
  const start = h === 'left' ? x0 + 3 : h === 'right' ? x0 + width - 3 - textW : x0 + (width - textW) / 2;
  const tx = start + textEm(text.slice(0, at), narrow) * em;
  const tw = textEm(target, narrow) * em;

  const w = tw + em * 0.6;
  const hh = Math.min(em * 1.35, height - 2);
  const left = tx + tw / 2 - w / 2;
  const top = y0 + height / 2 - hh / 2;

  const ellipse: Ellipse = {
    from: toAnchor(ws, left, top),
    to: toAnchor(ws, left + w, top + hh),
    x: Math.round(left * EMU_PER_PX),
    y: Math.round(top * EMU_PER_PX),
    cx: Math.round(w * EMU_PER_PX),
    cy: Math.round(hh * EMU_PER_PX),
  };
  let sheets = registry.get(ws.workbook);
  if (!sheets) registry.set(ws.workbook, (sheets = new Map()));
  const list = sheets.get(ws.name) ?? [];
  list.push(ellipse);
  sheets.set(ws.name, list);
}

/** 登録した丸の数(テスト用) */
export function shapeCount(wb: ExcelJS.Workbook, sheet: string): number {
  return registry.get(wb)?.get(sheet)?.length ?? 0;
}

// ---------------------------------------------------------------------------
// xlsx への書き足し
// ---------------------------------------------------------------------------

const anchorXml = (tag: string, a: Anchor) =>
  `<xdr:${tag}><xdr:col>${a.col}</xdr:col><xdr:colOff>${a.colOff}</xdr:colOff><xdr:row>${a.row}</xdr:row><xdr:rowOff>${a.rowOff}</xdr:rowOff></xdr:${tag}>`;

function drawingXml(list: Ellipse[]): string {
  const shapes = list
    .map(
      (e, i) =>
        `<xdr:twoCellAnchor>${anchorXml('from', e.from)}${anchorXml('to', e.to)}` +
        `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="${i + 2}" name="丸 ${i + 1}"/><xdr:cNvSpPr/></xdr:nvSpPr>` +
        `<xdr:spPr><a:xfrm><a:off x="${e.x}" y="${e.y}"/><a:ext cx="${e.cx}" cy="${e.cy}"/></a:xfrm>` +
        `<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:noFill/>` +
        `<a:ln w="9525"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln></xdr:spPr></xdr:sp>` +
        `<xdr:clientData/></xdr:twoCellAnchor>`,
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ' +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    shapes +
    '</xdr:wsDr>'
  );
}

const unescapeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const DRAWING_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing';

/** 書き出した xlsx に、登録した丸を書き足す(登録が無ければそのまま返す) */
export async function addShapes(buffer: ExcelJS.Buffer, wb: ExcelJS.Workbook): Promise<ExcelJS.Buffer> {
  const sheets = registry.get(wb);
  if (!sheets || sheets.size === 0) return buffer;
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const read = async (path: string) => (await zip.file(path)?.async('string')) ?? '';

  const workbook = await read('xl/workbook.xml');
  const wbRels = await read('xl/_rels/workbook.xml.rels');
  let types = await read('[Content_Types].xml');
  let drawingNo = Object.keys(zip.files).filter((f) => /^xl\/drawings\/drawing\d+\.xml$/.test(f)).length;

  for (const [name, list] of sheets) {
    if (list.length === 0) continue;
    // シート名 → シートのファイル
    const sheetTag = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]).find((t) => {
      const n = t.match(/name="([^"]*)"/);
      return n && unescapeXml(n[1]) === name;
    });
    const rid = sheetTag?.match(/r:id="([^"]*)"/)?.[1];
    const rel = rid ? [...wbRels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((t) => t.includes(`Id="${rid}"`)) : undefined;
    const target = rel?.match(/Target="([^"]*)"/)?.[1];
    if (!target) continue;
    const sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    let sheet = await read(sheetPath);
    // 既存の図形(写真など)があるシートは対象外(台帳のシートには無い)
    if (/<drawing r:id=/.test(sheet)) continue;
    const fileName = sheetPath.split('/').pop()!;
    const relsPath = `xl/worksheets/_rels/${fileName}.rels`;

    let drawingPath: string;
    do {
      drawingNo++;
      drawingPath = `xl/drawings/drawing${drawingNo}.xml`;
    } while (zip.file(drawingPath));
    zip.file(drawingPath, drawingXml(list));
    types = types.replace(
      '</Types>',
      `<Override PartName="/${drawingPath}" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`,
    );

    // シートの関係ファイルに図形を追加
    let rels = await read(relsPath);
    if (!rels) {
      rels =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
    }
    let n = 1;
    while (rels.includes(`Id="rIdShape${n}"`)) n++;
    const shapeRid = `rIdShape${n}`;
    rels = rels.replace(
      '</Relationships>',
      `<Relationship Id="${shapeRid}" Type="${DRAWING_TYPE}" Target="../drawings/drawing${drawingNo}.xml"/></Relationships>`,
    );
    zip.file(relsPath, rels);

    // シートに <drawing> を追加
    if (!sheet.includes('xmlns:r=')) {
      sheet = sheet.replace(
        '<worksheet ',
        '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ',
      );
    }
    // 要素の順番の決まり:drawing は legacyDrawing・tableParts・extLst より前
    const tag = `<drawing r:id="${shapeRid}"/>`;
    const before = ['<legacyDrawing', '<legacyDrawingHF', '<picture', '<oleObjects', '<controls', '<webPublishItems', '<tableParts', '<extLst', '</worksheet>']
      .map((t) => sheet.indexOf(t))
      .filter((i) => i >= 0);
    const pos = Math.min(...before);
    sheet = sheet.slice(0, pos) + tag + sheet.slice(pos);
    zip.file(sheetPath, sheet);
  }
  zip.file('[Content_Types].xml', types);
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
}
