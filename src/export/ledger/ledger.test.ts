import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { addEquipmentRecord, caseProgress, checklistOf, createCase, entryKey, updateEntry } from '../../logic/inspectionCase';
import { makeBuilding, makeSite } from '../../test/fixtures';
import type { BuildingInfo, InspectionCase, Tenant } from '../../types/inspection';
import { floorApplies } from '../../logic/floorRequirements';
import { addLedgerSheets, needsDisasterManagement, usageText } from './ledger';
import layoutJson from './ledgerLayout.json';
import JSZip from 'jszip';
import { addShapes } from '../shapes';

const site = makeSite({
  name: '尾張ビル',
  address: '高知市本町1丁目2番3号',
  siteArea: 1234.5,
  representative: { org: '尾張興産株式会社', title: '代表取締役', name: '尾張太郎' },
});

function tenants(n: number): Tenant[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i}`, name: `テナント${i + 1}`, usage: '3ロ', floor: String((i % 8) + 1), area: 50, capacity: 10,
  }));
}

function building(overrides: Partial<BuildingInfo> = {}): BuildingInfo {
  return makeBuilding({
    usage: '16イ', subUsages: ['3ロ', '15'], totalFloorArea: 2400, floorsAbove: 8, floorsBelow: 1, capacity: 420,
    floorAreas: { B1: 200, '1': 300, '2': 300, '3': 300, '4': 300, '5': 250, '6': 250, '7': 250, '8': 250 },
    tenants: tenants(2),
    installedEquipment: ['extinguisher', 'autoFireAlarm', 'guideLight', 'evacuationDevice'],
    hasMultipleOwners: true,
    notifications: { fireManagerAppointment: 'submitted', firePreventionPlan: 'notSubmitted' },
    ...overrides,
  });
}

function makeCase(b: BuildingInfo = building()): InspectionCase {
  return createCase(site, [b], { inspectionDate: '2026-12-03', inspectors: [{ rank: '消防司令補', name: '消防太郎' }] });
}

async function build(c: InspectionCase) {
  const wb = new ExcelJS.Workbook();
  addLedgerSheets(wb, c);
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(await wb.xlsx.writeBuffer());
  return read;
}

const v = (ws: ExcelJS.Worksheet, addr: string) => ws.getCell(addr).value;

/** 丸囲み(図形)を書き足したファイルから、シートの丸の位置([列, 行]・0始まり、左上)を取り出す */
async function circles(c: InspectionCase, sheet: string): Promise<[number, number][]> {
  const wb = new ExcelJS.Workbook();
  addLedgerSheets(wb, c);
  const buf = await addShapes(await wb.xlsx.writeBuffer(), wb);
  // Excel で開けること(ExcelJS で読み直せる)
  await new ExcelJS.Workbook().xlsx.load(buf);
  const zip = await JSZip.loadAsync(buf);
  const workbook = await zip.file('xl/workbook.xml')!.async('string');
  const rid = workbook.match(new RegExp(`<sheet[^>]*name="${sheet}"[^>]*r:id="([^"]*)"`))?.[1];
  const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
  const target = rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]*)"`))![1];
  const file = target.replace(/^\/?(xl\/)?/, '');
  const sheetRels = await zip.file(`xl/worksheets/_rels/${file.split('/').pop()}.rels`)?.async('string');
  const drawing = sheetRels?.match(/Target="\.\.\/drawings\/(drawing\d+\.xml)"/)?.[1];
  if (!drawing) return [];
  const xml = await zip.file(`xl/drawings/${drawing}`)!.async('string');
  expect(xml).toContain('prst="ellipse"');
  return [...xml.matchAll(/<xdr:from><xdr:col>(\d+)<\/xdr:col><xdr:colOff>\d+<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row>/g)].map(
    (m) => [Number(m[1]), Number(m[2])],
  );
}

describe('防火対象物台帳', () => {
  it('台帳表〜テナント台帳を作り、8階以上の棟は棟別 裏へ続ける', async () => {
    const wb = await build(makeCase());
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      '台帳表（防火）', '台帳裏', '棟別 表', '棟別 裏',
      '新検査項目・法令(表)', '新検査項目・法令(裏)', '新検査項目・条例(表)', '新検査項目・条例（裏）',
      'テナント台帳',
    ]);
  });

  it('枠(列幅・結合・固定の文字)は原本のとおり', async () => {
    const wb = await build(makeCase());
    const ws = wb.getWorksheet('台帳表（防火）')!;
    const l = layoutJson.sheets.omote;
    expect(ws.columns.slice(0, l.cols.length).map((c) => c.width)).toEqual(l.cols);
    expect(v(ws, 'A1')).toBe('防火対象物台帳');
    expect(ws.getCell('A1').font.name).toBe('ＭＳ 明朝');
    expect(ws.getCell('F3').isMerged).toBe(true);
    // 敷地番号(署所-項-地区-番号)は文字列の書式(「02」の0が消えない)。隣の「-」の書式は変えない
    for (const a of ['Z1', 'AD1', 'AH1', 'AK1']) {
      expect(ws.getCell(a).numFmt).toBe('@');
      expect(ws.getCell(a).alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' });
    }
    expect(ws.getCell('AB1').numFmt).not.toBe('@');
    expect(ws.pageSetup.fitToPage).toBe(true);
    // 罫線だけのセルも原本のとおり(結合範囲内は読み込み時に左上の書式が写るため、結合していないセルで確かめる)
    const t = layoutJson.sheets.tobetsu;
    const tws = wb.getWorksheet('棟別 表')!;
    const merged = (r: number, c: number) => t.merges.some(([r1, c1, r2, c2]) => r >= r1 && r <= r2 && c >= c1 && c <= c2);
    let checked = 0;
    for (const [r, c1, c2, st] of t.runs) {
      const want = (layoutJson.styles[st] as { b?: Record<string, string> }).b ?? {};
      for (let col = c1; col <= c2; col++) {
        if (merged(r, col)) continue;
        const b = tws.getCell(r, col).border ?? {};
        expect({ r, col, got: [b.top?.style, b.bottom?.style, b.left?.style, b.right?.style] }).toEqual({ r, col, got: [want.t, want.b, want.l, want.r] });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('文字ごとの字体は原本のとおり(検査項目の○は16pt、狭い欄の縦書きは小さく)', async () => {
    const ws = (await build(makeCase())).getWorksheet('新検査項目・条例(表)')!;
    const rich = (addr: string) =>
      (v(ws, addr) as ExcelJS.CellRichTextValue).richText.map((t) => [t.text, t.font?.size]);
    expect(rich('H3')).toEqual([['○', 16], ['　火災予防上安全な位置･距離', 9]]);
    expect(rich('B8')).toEqual([['設備\nサウナ\n乾燥・', 8], ['\n③', 10]]);
    expect(rich('B11')).toEqual([['設備\n給湯湯沸', 9], ['\n④', 10]]);
  });

  it('印刷範囲は枠だけ(枠の外の空の結合を含めると1ページに合わせるときに縮む)', async () => {
    const wb = await build(makeCase());
    const area = (n: string) => wb.getWorksheet(n)!.pageSetup.printArea;
    expect(area('台帳裏')).toBe('A1:X44');
    expect(area('新検査項目・法令(表)')).toBe('A1:AD69');
    expect(area('新検査項目・法令(裏)')).toBe('A1:AD71');
    expect(area('棟別 表')).toBe('A1:W59');
    // 台帳裏の枠の外(Y列より右)に結合セルを作らない
    const ura = wb.getWorksheet('台帳裏')!;
    expect(ura.getCell('AA9').isMerged).toBe(false);
  });

  it('防災管理が必要な棟があれば台帳表(防災)を使う', async () => {
    expect(needsDisasterManagement(building({ totalFloorArea: 52000 }))).toBe(true);
    expect(needsDisasterManagement(building({ totalFloorArea: 15000 }))).toBe(false);
    expect(needsDisasterManagement(building({ floorsAbove: 11, totalFloorArea: 10000 }))).toBe(true);
    expect(needsDisasterManagement(building({ usage: '5ロ', subUsages: [], floorsAbove: 11, totalFloorArea: 90000 }))).toBe(false);
    expect(needsDisasterManagement(building({ usage: '16の2', subUsages: [], totalFloorArea: 1000 }))).toBe(true);

    const wb = await build(makeCase(building({ totalFloorArea: 52000 })));
    const ws = wb.worksheets[0];
    expect(ws.name).toBe('台帳表（防災）');
    expect(v(ws, 'A13')).toBe('防火・防災管理');
    expect(v(ws, 'A27')).toBe('統括防火・防災管理');
  });

  it('棟別の最高高さ(入力があるときのみ数字を入れる)', async () => {
    const ws = (await build(makeCase(building({ height: 32.5 })))).getWorksheet('棟別 表')!;
    expect(v(ws, 'I1')).toBe('最高高さ　32.5ｍ');
    const blank = (await build(makeCase())).getWorksheet('棟別 表')!;
    expect(v(blank, 'I1')).toBe('最高高さ　　ｍ');
  });

  it('棟別の用途は入力した各階の用途(未入力の階は16項ならテナントの用途)', async () => {
    const b = building({ floorUses: { B1: '駐車場', '2': '事務所' } });
    const ws = (await build(makeCase(b))).getWorksheet('棟別 表')!;
    // 列は地階から順:G=B1、I=1階、K=2階
    expect([v(ws, 'G25'), v(ws, 'K25')]).toEqual(['駐車場', '事務所']);
    expect(v(ws, 'I25')).toBe('3項ロ'); // 1階はテナントの用途のまま
  });

  it('相手方の電話番号は所有者のTEL、緊急連絡先は夜間等連絡氏名・TEL(ハイフンを入れる)', async () => {
    const c = makeCase();
    c.site = { ...c.site, phone: '0888569902', emergencyName: '尾張次郎', emergencyPhone: '09012345678' };
    const ws = (await build(c)).getWorksheet('台帳表（防火）')!;
    expect(v(ws, 'AE7')).toBe('088-856-9902');
    expect(v(ws, 'Y5')).toBe('尾張次郎\n090-1234-5678');
  });

  it('台帳表に敷地と棟の概要を書く', async () => {
    const ws = (await build(makeCase())).getWorksheet('台帳表（防火）')!;
    expect(v(ws, 'F3')).toBe('尾張ビル');
    expect(v(ws, 'Y3')).toBe('高知市本町1丁目2番3号');
    expect(v(ws, 'AE11')).toBe(1234.5);
    expect(v(ws, 'Y5')).toBeNull();
    expect(v(ws, 'AE7')).toBeNull();
    // 棟別概要表は中央ぞろえ、延べ面積は高さのみ中央で右寄せ
    expect(ws.getCell('C41').alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' });
    expect(ws.getCell('AB41').alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' });
    expect(ws.getCell('T41').alignment).toMatchObject({ horizontal: 'right', vertical: 'middle' });
    expect(ws.getCell('T41').numFmt).toBe('#,##0');
    expect(ws.getCell('AE11').numFmt).toBe('#,##0.00');
    expect(v(ws, 'G5')).toBe('尾張興産株式会社\n代表取締役　尾張太郎');
    // 選択肢は原本の文字のまま、選んだほう(複数・要否)を丸で囲む
    expect(v(ws, 'Q13')).toBe('単一 ・ 複数');
    const marks = await circles(makeCase(), '台帳表（防火）');
    expect(marks).toHaveLength(2);
    expect(marks.every(([, r]) => r === 12 || r === 13)).toBe(true);
    expect(marks[0][0]).toBeGreaterThanOrEqual(18); // 「複数」は右側(S列以降)
    expect(v(ws, 'C41')).toBe('第1棟');
    expect([v(ws, 'P41'), v(ws, 'R41'), v(ws, 'T41'), v(ws, 'AB41')]).toEqual([8, 1, 2400, 420]);
    expect(v(ws, 'AI37')).toBe(420);
    // 原本の計算式の結果(0)は残さない
    expect(v(ws, 'AF41')).toBeFalsy();
    expect(v(ws, 'AB43')).toBeFalsy();
  });

  it('台帳裏に届出済みの条例の届出を書く(火を使用する設備等は設備ごと)', async () => {
    const b = building({
      facilities: ['substation', 'kitchen', 'generator'],
      notifications: { useStartNotice: 'submitted', fireEquipmentNotice: 'submitted', fireManagerAppointment: 'submitted', smallHazmatNotice: 'notSubmitted' },
    });
    const ws = (await build(makeCase(b))).getWorksheet('台帳裏')!;
    expect([v(ws, 'B2'), v(ws, 'B3'), v(ws, 'B4'), v(ws, 'B5'), v(ws, 'B6')]).toEqual(['防火対象物使用開始届', '厨房設備', '発電設備', '変電設備', null]);
    expect(ws.getCell('B3').alignment.horizontal).toBe('center');
  });

  it('台帳表に敷地番号(4つの欄)・用途地域を書き、防火地域を丸で囲む', async () => {
    const c = makeCase();
    c.site = { ...c.site, siteNumber: { office: '99', usage: '032', district: '01', number: '012' }, zoning: '商業地域', fireZone: 'quasiFire' };
    const ws = (await build(c)).getWorksheet('台帳表（防火）')!;
    expect(['Z1', 'AD1', 'AH1', 'AK1'].map((a) => v(ws, a))).toEqual(['99', '032', '01', '012']);
    expect(v(ws, 'E11')).toBe('商業地域');
    expect(v(ws, 'R11')).toBe('防火・準防火・その他');
    const marks = await circles(c, '台帳表（防火）');
    expect(marks).toHaveLength(3);
    // 「準防火」の丸は11〜12行目(0始まりで10〜11)、R〜Z列(17〜25)の中ほど
    const zone = marks.find(([, r]) => r === 10 || r === 11)!;
    expect(zone[0]).toBeGreaterThanOrEqual(18);
    expect(zone[0]).toBeLessThanOrEqual(23);
  });

  it('現場チェックで記録した設備等は1件1行で、届出年月日(和暦)・番号・場所(少量危険物は数量も)を書く。記録の無い設備は区分だけ', async () => {
    const b = building({
      facilities: ['substation', 'kitchen', 'smallQuantityHazmat'],
      notifications: { useStartNotice: 'notSubmitted', fireEquipmentNotice: 'submitted', fireManagerAppointment: 'submitted', smallHazmatNotice: 'submitted' },
    });
    let c = makeCase(b);
    c = addEquipmentRecord(c, entryKey(b.id, 'FU-005'), { floor: 'B1', place: '電気室', facility: 'generator', date: '2026-12-03', number: '123' });
    c = addEquipmentRecord(c, entryKey(b.id, 'HZ-001'), { floor: '1', place: '倉庫', date: '', number: '', quantity: '灯油 400L' });
    const ws = (await build(c)).getWorksheet('台帳裏')!;
    expect(['B2', 'I2', 'P2', 'R2'].map((a) => v(ws, a))).toEqual(['発電設備', 'R8.12.3', '123', '地下1階 電気室']);
    expect(['B3', 'I3', 'P3', 'R3'].map((a) => v(ws, a))).toEqual(['厨房設備', null, null, null]);
    expect(['B4', 'I4', 'P4', 'R4'].map((a) => v(ws, a))).toEqual(['少量危険物貯蔵取扱届', null, null, '1階 倉庫 灯油 400L']);
    expect(v(ws, 'B5')).toBe(null);
  });

  it('棟別に階・床面積・無窓階・用途・設置状況を書く', async () => {
    const b = building({
      openingRecords: [{ id: 'o1', floor: '2', floorArea: 300, openings: [], memo: '', photoIds: [], photoCaptions: {} }],
      hasWindowlessFloor: true,
    });
    const wb = await build(makeCase(b));
    const ws = wb.getWorksheet('棟別 表')!;
    expect([v(ws, 'B5'), v(ws, 'D5'), v(ws, 'K5'), v(ws, 'V1')]).toEqual(['16', 'イ', '非該当', '001']);
    expect(v(ws, 'M1')).toBe('高層建築物（該・非）');
    expect(['G', 'I', 'K', 'M', 'O', 'Q', 'S'].map((c) => v(ws, `${c}19`))).toEqual(['B1', '1', '2', '3', '4', '5', '6']);
    expect(v(ws, 'I23')).toBe(300);
    // 無窓階は「該・非」のまま丸で囲む:2階(K・L列)は開口部なし → 無窓階で「該」、地階と記録の無い階は丸なし
    expect(v(ws, 'K21')).toBe('該・非');
    const marks = await circles(makeCase(b), '棟別 表');
    expect(marks).toHaveLength(2); // 高層建築物(非)と2階の無窓階(該)
    expect(marks[0][1]).toBe(0);
    expect(marks[0][0]).toBeGreaterThanOrEqual(15); // 「非」は右寄り(P列以降)
    expect(marks[1]).toEqual([10, 20]); // 2階の「該」はK列の21行目
    expect(v(ws, 'I25')).toBe('3項ロ');
    // 設置基準及び現状:基準=要、現状=有(未設置は無)を各階に
    expect([v(ws, 'G36'), v(ws, 'H36'), v(ws, 'S36'), v(ws, 'T36')]).toEqual(['要', null, '要', null]); // 消火器の現状は手書き(能力単位)
    expect(v(ws, 'U36')).toBe('基:');
    expect([v(ws, 'G42'), v(ws, 'H42')]).toEqual(['要', '有']);
    // 延べ面積は最後の1枚の計の欄
    expect(v(ws, 'U23')).toBeFalsy();
    const back = wb.getWorksheet('棟別 裏')!;
    expect([v(back, 'G19'), v(back, 'I19')]).toEqual(['7', '8']);
    expect(v(back, 'U23')).toBe(2400);
    expect([v(back, 'G36'), v(back, 'H36'), v(back, 'U36')]).toEqual(['要', null, null]);
    // 続きの1枚は見出しを書かない(記入例のとおり)
    expect(v(back, 'B5')).toBeFalsy();
    expect(v(back, 'V1')).toBeFalsy();
  });

  it('主要構造部は耐火構造(内装難燃)のとき「耐火」を丸で囲む', async () => {
    const b = building({ structure: 'fireResistantFinish', hasWindowlessFloor: false, isHighRise: true });
    const marks = await circles(makeCase(b), '棟別 表');
    expect(marks.some(([c, r]) => r === 16 && c >= 4 && c <= 8)).toBe(true); // E〜I列の17行目
    const none = await circles(makeCase(building({ structure: 'fireResistant' })), '棟別 表');
    expect(none.some(([, r]) => r === 16)).toBe(false);
  });

  it('棟別:未設置の現状は空欄、義務なしで設置済みは「任」、階の決まりがある設備はその階だけ', async () => {
    const b = building({
      usage: '15', subUsages: [], tenants: [], floorsAbove: 5, floorsBelow: 1, totalFloorArea: 6000, capacity: 100,
      floorAreas: { B1: 1000 }, installedEquipment: ['sprinkler', 'standpipe'],
    });
    const ws = (await build(makeCase(b))).getWorksheet('棟別 表')!;
    // 列:G=B1、I=1階、K=2階、M=3階
    expect([v(ws, 'G38'), v(ws, 'H38'), v(ws, 'U38')]).toEqual(['任', '有', null]);
    expect([v(ws, 'G42'), v(ws, 'H42')]).toEqual(['要', null]); // 自火報:義務あり・未設置
    expect([v(ws, 'G51'), v(ws, 'K51'), v(ws, 'M51'), v(ws, 'N51')]).toEqual([null, null, '要', '有']); // 連結送水管は3階以上
    expect(v(ws, 'U23')).toBe(6000);
  });

  it('立入検査表:適=○、否=×、設置済みの設備の否=△、未判定は空欄', async () => {
    let c = makeCase();
    const k = (id: string) => entryKey('b1', id);
    expect(checklistOf(c, 'b1')).toEqual(expect.arrayContaining(['FM-001', 'EQ-001', 'EQ-004', 'EV-001']));
    c = updateEntry(c, k('FM-001'), { result: 'compliant' });
    c = updateEntry(c, k('EV-001'), { result: 'nonCompliant' });
    c = updateEntry(c, k('EQ-001'), { result: 'compliant' });
    c = updateEntry(c, k('EQ-004'), { result: 'nonCompliant' });
    const wb = await build(c);
    const h1 = wb.getWorksheet('新検査項目・法令(表)')!;
    expect([v(h1, 'F3'), v(h1, 'I3')]).toEqual(['16', 'イ']);
    expect(h1.getCell('F3').alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' });
    expect([v(h1, 'Q3'), v(h1, 'Q5'), v(h1, 'Q6')]).toEqual(['R8', 12, 3]);
    expect(v(h1, 'Q7')).toBeFalsy(); // 検査担当者は押印するので空欄
    // 措置命令等(法3・法5・法5の3)の8か所は初期値で○
    expect([11, 13, 15, 17, 19, 21, 23, 25].map((r) => v(h1, `Q${r}`))).toEqual(Array(8).fill('○'));
    expect(v(h1, 'Q27')).toBe('○');
    expect(v(h1, 'Q29')).toBeFalsy();
    const h2 = wb.getWorksheet('新検査項目・法令(裏)')!;
    expect(v(h2, 'Q11')).toBe('×');
    expect(v(h2, 'Q15')).toBe('○');
    expect(v(h2, 'Q25')).toBe('△');
  });

  it('立入検査表:適法未設は適と同じ○', async () => {
    const b = building({ installedEquipment: [] });
    let c = makeCase(b);
    expect(checklistOf(c, 'b1')).toContain('EQ-005');
    c = updateEntry(c, entryKey('b1', 'EQ-005'), { result: 'compliantNotInstalled' });
    const wb = await build(c);
    expect(v(wb.getWorksheet('新検査項目・法令(裏)')!, 'Q29')).toBe('○');
    expect(caseProgress(c)).toMatchObject({ done: 1, compliant: 1 });
  });

  it('立入検査表は棟が複数でも1つ。どれかの棟で違反があれば×', async () => {
    const a = building({ id: 'a', label: '本館' });
    const w = building({ id: 'w', label: '倉庫棟', usage: '14', subUsages: [], tenants: [] });
    let c = createCase(site, [a, w], { inspectionDate: '2026-12-03', inspectors: [{ rank: '消防司令補', name: '消防太郎' }] });
    expect(checklistOf(c, 'a')).toContain('EQ-001');
    expect(checklistOf(c, 'w')).toContain('EQ-001');
    c = updateEntry(c, entryKey('a', 'FM-001'), { result: 'compliant' });
    c = updateEntry(c, entryKey('a', 'EQ-001'), { result: 'compliant' });
    c = updateEntry(c, entryKey('w', 'EQ-001'), { result: 'nonCompliant' });
    const wb = await build(c);
    const names = wb.worksheets.map((x) => x.name);
    expect(names.filter((n) => n.startsWith('新検査項目'))).toEqual([
      '新検査項目・法令(表)', '新検査項目・法令(裏)', '新検査項目・条例(表)', '新検査項目・条例（裏）',
    ]);
    const h1 = wb.getWorksheet('新検査項目・法令(表)')!;
    expect(v(h1, 'C5')).toBe('尾張ビル');
    expect(v(h1, 'Q27')).toBe('○');
    expect(v(wb.getWorksheet('新検査項目・法令(裏)')!, 'Q15')).toBe('△'); // 倉庫棟の消火器(設置済み)が否
  });

  it('収容人員の内訳(従業者等・その他(㎡割))を台帳表・棟別・テナント台帳に書く', async () => {
    const b = building({
      usage: '15', subUsages: [], floorsAbove: 2, floorsBelow: 0, capacity: 45,
      floorCapacities: { '1': 40, '2': 5 },
      floorCapacityParts: { '1': { staff: 10, other: 30 }, '2': { staff: 5 } },
      tenants: [],
    });
    const wb = await build(makeCase(b));
    const front = wb.getWorksheet('台帳表（防火）')!;
    expect([v(front, 'AB41'), v(front, 'AF41'), v(front, 'AJ41')]).toEqual([45, 15, 30]);
    const tb = wb.getWorksheet('棟別 表')!;
    expect([v(tb, 'G29'), v(tb, 'G31'), v(tb, 'I29'), v(tb, 'I31')]).toEqual([10, 30, 5, 0]);

    // 16項のテナント:内訳は従業員等(上段)・その他(下段)、内訳の無い以前のデータは備考に合計
    const t16 = building({
      tenants: [
        { id: 'x', name: '喫茶', usage: '3ロ', floor: '1', capacity: 45, staff: 5, other: 40 },
        { id: 'y', name: '事務所', usage: '15', floor: '2', capacity: 20 },
      ],
    });
    const tw = (await build(makeCase(t16))).getWorksheet('テナント台帳')!;
    expect([v(tw, 'F5'), v(tw, 'F6'), v(tw, 'I5')]).toEqual([5, 40, null]);
    expect([v(tw, 'F7'), v(tw, 'I7')]).toEqual([null, '収容人員 20人']);
  });

  it('テナント台帳は1枚15件、超えたら2枚目へ', async () => {
    const wb = await build(makeCase(building({ tenants: tenants(16) })));
    const sheets = wb.worksheets.filter((w) => w.name.startsWith('テナント台帳'));
    expect(sheets.map((w) => w.name)).toEqual(['テナント台帳', 'テナント台帳_2']);
    const ws = sheets[0];
    expect(ws.headerFooter.oddHeader).toContain('テ ナ ン ト 台 帳');
    expect(v(ws, 'G1')).toBe('令和8年12月3日現在状況');
    expect([v(ws, 'A5'), v(ws, 'B5'), v(ws, 'D5'), v(ws, 'E5')]).toEqual(['1', 'テナント1', '3項ロ', 50]);
    expect(v(ws, 'I5')).toBe('収容人員 10人');
    expect(v(sheets[1], 'B5')).toBe('テナント16');
  });

  it('設備の設置階', () => {
    expect(['B1', '1', '3'].map((f) => floorApplies('connectedSprinkler', f))).toEqual([true, false, false]);
    expect(['B1', '2', '3'].map((f) => floorApplies('standpipe', f))).toEqual([false, false, true]);
    expect(['10', '11'].map((f) => floorApplies('emergencyOutlet', f))).toEqual([false, true]);
    expect(['B1', '1', '2', '10', '11'].map((f) => floorApplies('evacuationDevice', f))).toEqual([true, false, true, true, false]);
    expect(floorApplies('autoFireAlarm', '1')).toBe(true);
  });

  it('項の表記', () => {
    expect(usageText('3ロ')).toBe('3項ロ');
    expect(usageText('6イ(1)')).toBe('6項イ(1)');
    expect(usageText('16の2')).toBe('16の2項');
    expect(usageText('15')).toBe('15項');
  });
});
