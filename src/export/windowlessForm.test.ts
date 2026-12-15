import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { createCase } from '../logic/inspectionCase';
import { makeBuilding, makeSite } from '../test/fixtures';
import type { OpeningFloorRecord, WindowOpening } from '../types/inspection';
import { buildWorkbook } from './buildWorkbook';
import JSZip from 'jszip';
import { addShapes, shapeCount } from './shapes';
import { addWindowlessForms, openingRow } from './windowlessForm';

const opening = (o: Partial<WindowOpening>): WindowOpening => ({
  id: 'o', direction: '南', location: '事務室', kind: 'sliding', width: 180, height: 130, count: 1, photoIds: [], photoCaptions: {}, ...o,
});

const record = (o: Partial<OpeningFloorRecord> = {}): OpeningFloorRecord => ({
  id: 'r', floor: '2', floorArea: 300, memo: '', photoIds: [], photoCaptions: {},
  openings: [opening({ id: 'a', count: 4 }), opening({ id: 'b', direction: '東', location: '', kind: 'full', width: 90, height: 200 })],
  ...o,
});

function makeCase(records: OpeningFloorRecord[], buildings = 1) {
  const bs = Array.from({ length: buildings }, (_, i) => makeBuilding({ id: `b${i}`, label: `${i + 1}号棟`, openingRecords: records }));
  return createCase(makeSite({ name: '尾張ビル', address: '高知市本町1丁目' }), bs, {
    inspectionDate: '2026-12-12', inspectors: [{ rank: '消防司令補', name: '消防太郎' }],
  });
}

describe('普通階・無窓階算定書', () => {
  it('開口部1行分:引き違いは有効幅、箇所数・大型開口部を表示', () => {
    expect(openingRow(opening({ count: 4 }))).toEqual({
      place: '南面 事務室', sill: '', size: '1.80×1.30×4箇所\n(有効 0.90×1.30)', subtotal: 4.68, kind: '引き違い\n(大型開口部)',
    });
    expect(openingRow(opening({ kind: 'full', width: 90, height: 200 })).kind).toBe('全面\n(大型開口部)');
    // FIX・自動ドアは全面で計算し、種別欄にそのまま書く
    expect(openingRow(opening({ kind: 'fix', width: 90, height: 200 }))).toMatchObject({ kind: 'FIX\n(大型開口部)', subtotal: 1.8 });
    expect(openingRow(opening({ kind: 'autoDoor', width: 160, height: 200 }))).toMatchObject({ kind: '自動ドア\n(大型開口部)', subtotal: 3.2 });
    expect(openingRow(opening({ sillHeight: 85 })).sill).toBe('0.85');
    expect(openingRow(opening({ width: 80 })).subtotal).toBe(0); // 有効幅40cm
    expect(openingRow(opening({ width: undefined })).subtotal).toBe('');
  });

  it('記録した階ごとに1シート、表と計算結果の丸', () => {
    const wb = new ExcelJS.Workbook();
    addWindowlessForms(wb, makeCase([record(), record({ id: 'r2', floor: '3', floorArea: undefined })]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['算定書 2階', '算定書 3階']);
    const ws = wb.getWorksheet('算定書 2階')!;
    expect(ws.getCell('H5').value).toBe('尾張ビル');
    expect([ws.getCell('V6').value, ws.getCell('Y6').value, ws.getCell('AA6').value]).toEqual(['R8', 12, 12]);
    expect(ws.getCell('Z7').value).toBe('消防太郎');
    expect(ws.getCell('B10').value).toBe('（　　2　階）');
    expect([ws.getCell('A12').value, ws.getCell('G12').value, ws.getCell('M12').value]).toEqual([300, 10, 6.48]);
    expect(ws.getCell('C18').value).toBe('南面 事務室');
    expect(ws.getCell('I18').value).toBe('1.80×1.30×4箇所\n(有効 0.90×1.30)');
    expect(ws.getCell('P18').value).toBe(4.68);
    expect(ws.getCell('P20').value).toBe(1.8);
    expect(ws.getCell('T20').value).toBe('全面\n(大型開口部)');
    // 表の外周と行の区切り
    expect(ws.getCell('A47').border.bottom?.style).toBe('thin');
    expect(ws.getCell('C20').border.top?.style).toBe('dotted');
    expect(ws.getCell('A11').border.top?.style).toBe('medium');
    expect(ws.pageSetup.printArea).toBe('A1:AE52');
    // 有効開口部 6.48㎡ < 10㎡ → 無窓
    expect(shapeCount(wb, '算定書 2階')).toBe(1);
    // 床面積が未入力の階は判定しない(丸なし)
    expect(shapeCount(wb, '算定書 3階')).toBe(0);
    expect(String(wb.getWorksheet('算定書 3階')!.getCell('A15').value)).toContain('床面積が未入力');
  });

  it('判定の丸は※消防機関判定の欄(W〜Z列)に付け、床からの高さはmで書く', async () => {
    const wb = new ExcelJS.Workbook();
    addWindowlessForms(wb, makeCase([record({ openings: [opening({ sillHeight: 85 })] })]));
    expect(wb.getWorksheet('算定書 2階')!.getCell('F18').value).toBe('0.85');
    const zip = await JSZip.loadAsync(await addShapes(await wb.xlsx.writeBuffer(), wb));
    const drawing = await zip.file(Object.keys(zip.files).find((f) => /drawings\/drawing\d+\.xml$/.test(f))!)!.async('string');
    const col = Number(drawing.match(/<xdr:from><xdr:col>(\d+)</)![1]);
    expect(col).toBeGreaterThanOrEqual(22); // 0始まり:22=W列
    expect(col).toBeLessThanOrEqual(25);
  });

  it('開口部が15行を超える階は続きのシートに分ける', () => {
    const many = Array.from({ length: 17 }, (_, i) => opening({ id: `o${i}` }));
    const wb = new ExcelJS.Workbook();
    addWindowlessForms(wb, makeCase([record({ openings: many })]));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['算定書 2階', '算定書 2階 その2']);
    expect(wb.getWorksheet('算定書 2階 その2')!.getCell('C20').value).toBe('南面 事務室');
    expect(wb.getWorksheet('算定書 2階 その2')!.getCell('C22').value).toBeNull();
  });

  it('棟が複数ならシート名と名称に棟名、Excel 出力に含まれる', () => {
    const wb = buildWorkbook(ExcelJS, makeCase([record()], 2));
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toContain('算定書 1号棟 2階');
    expect(names).toContain('算定書 2号棟 2階');
    expect(wb.getWorksheet('算定書 1号棟 2階')!.getCell('H5').value).toBe('尾張ビル　1号棟');
    // 記録が無ければ作らない
    expect(buildWorkbook(ExcelJS, makeCase([])).worksheets.some((w) => w.name.startsWith('算定書'))).toBe(false);
  });
});
