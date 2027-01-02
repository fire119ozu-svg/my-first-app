import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { addFloorDefect, createCase, entryKey, updateEntry } from '../logic/inspectionCase';
import { makeBuilding } from '../test/fixtures';
import type { InspectionCase, SiteInfo } from '../types/inspection';
import { buildWorkbook } from './buildWorkbook';
import { collectFindings, wrapHanging } from './officialForms';

const site: SiteInfo = {
  name: '〇〇ビル',
  address: '高知市〇〇町1番1号',
  representative: { org: '〇〇株式会社', title: '代表取締役', name: '高知 太郎' },
  witness: { org: '〇〇株式会社', title: '総務部 総務課  課長', name: '土佐　花子' },
};
const meta = {
  inspectionDate: '2026-11-27',
  inspectors: [
    { rank: '消防司令補', name: '消防  太郎' },
    { rank: '消防士', name: '山田' },
  ],
  office: { department: '高知市中央消防署特別消防第1係', phone: '0888560000' },
};
const a = makeBuilding({ id: 'a', label: '本館', usage: '3ロ', totalFloorArea: 600, floorsAbove: 3, capacity: 150, facilities: ['kitchen'] });
const b = makeBuilding({ id: 'b', label: '倉庫棟', usage: '14', totalFloorArea: 600, floorsAbove: 1, capacity: 5 });

async function load(c: InspectionCase) {
  const buf = await buildWorkbook(ExcelJS, c).xlsx.writeBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
}

function texts(ws: ExcelJS.Worksheet): string[] {
  const out: string[] = [];
  ws.eachRow((row) => row.eachCell((cell) => cell.value != null && out.push(String(cell.value))));
  return [...new Set(out)];
}

describe('official forms', () => {
  it('全シートに表示設定がある(無いと画面の拡大率125%のPCで行の高さが0.8倍に縮む)', async () => {
    const c = updateEntry(createCase(site, [a], meta), entryKey('a', 'EQ-001'), { result: 'nonCompliant' });
    const buf = await buildWorkbook(ExcelJS, c).xlsx.writeBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    expect(wb.worksheets.length).toBeGreaterThan(3);
    for (const ws of wb.worksheets) expect(ws.views.length, ws.name).toBeGreaterThan(0);
  });

  it('outputs only the notice (no findings wording) when nothing is non-compliant', async () => {
    const c = updateEntry(createCase(site, [a], meta), entryKey('a', 'FM-001'), { result: 'compliant' });
    const wb = await load(c);
    const names = wb.worksheets.map((w) => w.name);
    expect(names[0]).toBe('査察結果通知書');
    expect(names).not.toContain('指導事項');
    expect(names).not.toContain('改善計画・結果報告書');
    const all = texts(wb.getWorksheet('査察結果通知書')!).join('|');
    // 本文は原本と同じく1行ずつのセルに分けて書く(1行約47字)
    expect(texts(wb.getWorksheet('査察結果通知書')!).join('')).toContain('令和８年11月27日消防法第４条により立入検査を実施したところ、特に火災予防上の不備事項がなかったので通知します。');
    // 指導事項が無い場合は様式第4号の2
    expect(texts(wb.getWorksheet('査察結果通知書')!)).toContain('様式第４号の２');
    expect(texts(wb.getWorksheet('査察結果通知書')!)).not.toContain('様式第４号');
    expect(all).not.toContain('別紙');
  });

  it('通知書は交付用と決裁用の2枚で、決裁用だけに決裁欄(係〜署長)があり、内容は同じ', async () => {
    for (const hasFinding of [false, true]) {
      let c = createCase(site, [a], meta);
      if (hasFinding) c = updateEntry(c, entryKey('a', 'EQ-001'), { result: 'nonCompliant' });
      const wb = await load(c);
      const names = wb.worksheets.map((w) => w.name);
      expect(names.slice(0, 2)).toEqual(['査察結果通知書', '査察結果通知書(決裁用)']);
      const plain = texts(wb.getWorksheet('査察結果通知書')!);
      const approval = texts(wb.getWorksheet('査察結果通知書(決裁用)')!);
      for (const role of ['係', '主任', '係長', '統括', '副所長', '署長']) {
        expect(approval).toContain(role);
        expect(plain).not.toContain(role);
      }
      // 決裁欄以外は同じ内容
      const roles = ['係', '主任', '係長', '統括', '副所長', '署長'];
      expect(approval.filter((t) => t && !roles.includes(t))).toEqual(plain.filter(Boolean));
      // 決裁欄は用紙の最上部・様式番号の上(1行目。1項目5列)、押印欄は2行目
      const ws = wb.getWorksheet('査察結果通知書(決裁用)')!;
      const plainWs = wb.getWorksheet('査察結果通知書')!;
      // 綴じ代で隠れないよう1欄(5列)右へずらし、以前の「主任」の位置(6列目)から始める
      expect(ws.getCell(1, 1).value).toBeNull();
      expect(ws.getCell(1, 6).value).toBe('係');
      expect(ws.getCell(1, 31).value).toBe('署長');
      expect(String(ws.getCell(4, 1).value)).toMatch(/^様式第４号/);
      // 様式の字体は ＭＳ 明朝
      expect(ws.getCell(4, 1).font?.name).toBe('ＭＳ 明朝');
      expect(plainWs.getCell(4, 1).font?.name).toBe('ＭＳ 明朝');
      // 決裁欄と通知書の枠は濃い灰色の細線
      expect(ws.getCell(1, 6).border?.top?.color?.argb).toBe('FF595959');
      expect(plainWs.getCell(45, 2).border?.top?.color?.argb).toBe('FF595959');
      // 備考欄がある
      expect(plain).toContain('備\n考');
      // 押印欄は約1.5cm
      const stamp = ws.getRow(2).height ?? 0;
      expect(stamp).toBeGreaterThanOrEqual(36);
      expect(stamp).toBeLessThanOrEqual(46);
      // 原本と同じ方眼(58列・行の高さ9.75pt)。列は12pxで、縮小せずに A4 縦に収まる
      expect(ws.getColumn(58).width).toBeCloseTo(12 / 7);
      let total = 0;
      for (let r = 1; r <= ws.rowCount; r++) total += ws.getRow(r).height ?? 9.75;
      expect(total).toBeLessThanOrEqual(842 - (0.4 + 0.4) * 72);
      expect(((58 * 12) / 96) * 72).toBeLessThanOrEqual(595 - (0.5 + 0.5) * 72);
      expect(ws.getRow(10).height).toBe(9.75);
      expect(ws.pageSetup.printArea).toMatch(/^A1:BF\d+$/);
      // 交付用と行の高さ・各欄の位置がすべて同じ(宛名以下も下がらない)
      expect(ws.rowCount).toBe(plainWs.rowCount);
      for (let r = 1; r <= plainWs.rowCount; r++) {
        expect(ws.getRow(r).height, `row ${r}`).toBe(plainWs.getRow(r).height);
        // 決裁欄(1〜2行目)より下は全列が同じ
        if (r >= 3) for (let col = 1; col <= 58; col++) expect(ws.getCell(r, col).value, `${r},${col}`).toEqual(plainWs.getCell(r, col).value);
      }
    }
  });

  it('fills the notice from the case', async () => {
    const c = updateEntry(createCase(site, [a], meta), entryKey('a', 'EQ-001'), { result: 'nonCompliant' });
    const t = texts((await load(c)).getWorksheet('査察結果通知書')!);
    const all = t.join('|');
    expect(t).toContain('様式第４号');
    expect(t).not.toContain('様式第４号の２');
    // 発送番号・日付は原本どおり「防第」「号」「令和」「年」「月」「日」を別々のセルに(数字は空欄)
    for (const w of ['防第', '号', '令和', '年', '月', '日']) expect(t).toContain(w);
    // 発送番号・年・月・日の数字を入力するセル(結合して中央ぞろえ。番号は「防第」と「号」の間の中央)
    const ws = (await load(c)).getWorksheet('査察結果通知書')!;
    const r = (ws.getColumn(41).values as unknown[]).findIndex((v) => v === '防第');
    for (const [row, col, master] of [[r, 48, 46], [r + 2, 45, 44], [r + 2, 49, 48], [r + 2, 53, 52]]) {
      const cell = ws.getCell(row, col);
      expect(cell.isMerged).toBe(true);
      expect(cell.master.col).toBe(master);
      expect(cell.master.alignment?.horizontal).toBe('center');
      expect(cell.master.alignment?.vertical).toBe('middle');
      expect(cell.master.font?.name).toBe('ＭＳ 明朝');
      expect(cell.master.numFmt).toBe('[<10][DBNum3]0;0'); // 入力した1桁の数字は全角で表示
    }
    expect(t).toContain('高知市〇〇町１番１号');
    expect(t).toContain('〇〇株式会社');
    expect(t).toContain('代表取締役　高知　太郎　様'); // 姓と名の間は全角1字
    expect(t).toContain('所　属');
    expect(t).toContain('　高知市中央消防署特別消防第１係');
    expect(t).toContain('査察員');
    expect(t).toContain('　消防司令補　消防　太郎'); // 1人目の検査員のみ
    expect(all).not.toContain('山田');
    // 所在地・名称・立会者は見出しと値を別のセルに(原本どおり)
    expect(t).toContain('所在地');
    expect(t).toContain('　〇〇ビル');
    expect(t).toContain('　〇〇株式会社　総務部　総務課　課長　土佐　花子　様'); // 役職の語の間の半角空白も全角1字に
    const joined = t.join('');
    expect(joined).toContain('別紙のとおり火災予防上の不備事項があるので、是正するよう指導します。');
    expect(joined).toContain('高知市中央消防署に提出してください。');
    expect(all).toContain('ＴＥＬ　088-856-0000'); // ハイフン無しで入力してもハイフンを入れる
  });

  it('numbers findings across buildings and writes the guidance (様式第5号)', async () => {
    let c = createCase(site, [a, b], meta);
    c = updateEntry(c, entryKey('a', 'FR-001'), { result: 'nonCompliant', memo: '2階:厨房出入口' });
    c = updateEntry(c, entryKey('a', 'EQ-001'), { result: 'nonCompliant', memo: '屋上:ボイラー設備' });
    c = updateEntry(c, entryKey('b', 'EQ-001'), { result: 'nonCompliant' });
    c = updateEntry(c, entryKey('a', 'FM-001'), { result: 'compliant' });

    const f = collectFindings(c);
    // 同じ項目は棟をまとめて1件(棟ごとに分けない。2026年12月30日、利用者の指示)
    expect(f.map((x) => [x.no, x.item.id, x.places.map((p) => p.building.id)])).toEqual([
      [1, 'EQ-001', ['a', 'b']],
      [2, 'FR-001', ['a']],
    ]);

    const wb = await load(c);
    const g = texts(wb.getWorksheet('指導事項')!);
    expect(g).toContain('令和８年11月27日');
    expect(g.some((t) => t.startsWith('棟　：'))).toBe(false);
    expect(g[g.indexOf('指　　導　　事　　項') + 1]).toBe('敷地　：　〇〇ビル'); // 枠の1行目は敷地の名称
    const i = g.indexOf('１　消火器について(法第17条、令第10条、規則第６条から第９条)');
    expect(g.slice(i, i + 5)).toEqual([
      '１　消火器について(法第17条、令第10条、規則第６条から第９条)',
      '　　建物火災に適応する消火器具を消防法令に定める技術上の基準により設置すること。', // 2棟とも同じ文は1つ
      '　　　【本館】',
      '　　　　・屋上:ボイラー設備',
      '　　　【倉庫棟】', // メモが無い棟は棟名だけ
    ]);
    const j = g.indexOf('２　防炎物品の使用について(法第８条の３、令第４条の３)');
    // texts() は同じ文字列を1つにまとめるので、ここは行の順のまま見る(1列目=結合の左端)
    const rows: string[] = [];
    wb.getWorksheet('指導事項')!.eachRow((row) => rows.push(String(row.getCell(1).value ?? '')));
    const k = rows.indexOf('　　　【本館】', rows.indexOf(g[j]));
    expect(rows.slice(k, k + 2)).toEqual(['　　　【本館】', '　　　　・２階:厨房出入口']);
    expect(rows.some((t) => t.includes('指摘箇所'))).toBe(false);
    expect(g.some((t) => t.startsWith('３　'))).toBe(false);
  });

  it('指導事項の見出しが2行になるときは、2行目を番号の次の位置(全角1字下げ)から始める', async () => {
    let c = createCase(site, [b], meta);
    c = updateEntry(c, entryKey('b', 'EV-001'), { result: 'nonCompliant' });
    const g = texts((await load(c)).getWorksheet('指導事項')!);
    const heading = g.find((t) => t.startsWith('１　廊下・階段・避難口の物件存置について'))!;
    const [first, second] = heading.split('\n');
    expect(second.startsWith('　')).toBe(true);
    expect(second.startsWith('　　')).toBe(false);
    expect(heading.replace('\n　', '')).toBe('１　廊下・階段・避難口の物件存置について(法第８条の２の４、令第４条の２の３、火災予防条例第40条)');
    // 印刷プレビューと同じく、1行目は「…火災予防」まで、2行目は「条例」から1字下げて始まる
    expect(first.endsWith('火災予防')).toBe(true);
    expect(second).toBe('　条例第40条)');
  });

  it('指導文が2行になるときは、2行目を1行目の文字の頭の1字左から始める(印刷と同じ全角43字で改行)', async () => {
    let c = createCase(site, [a], meta);
    c = updateEntry(c, entryKey('a', 'FM-001'), { result: 'nonCompliant' });
    const g = texts((await load(c)).getWorksheet('指導事項')!);
    const text = g.find((t) => t.startsWith('　　政令で定める'))!;
    const [first, second] = text.split('\n');
    // 職場のPCの印刷プレビューでは1行目が「…所轄の消」まで入った
    expect(first).toBe('　　政令で定める資格を有する管理的、監督的な地位にある者を防火管理者に選任し、所轄の消');
    expect(second).toBe('　防署長に届け出ること。');
  });

  it('敷地にかかる指導事項(防火管理・届出)は棟が複数でも棟名を書かず、設備は棟名を書く', async () => {
    let c = createCase(site, [a, b], meta);
    c = updateEntry(c, entryKey('a', 'FM-001'), { result: 'nonCompliant', memo: '選任届なし' });
    c = updateEntry(c, entryKey('a', 'EQ-001'), { result: 'nonCompliant', memo: '２階' });
    const rows: string[] = [];
    (await load(c)).getWorksheet('指導事項')!.eachRow((row) => rows.push(String(row.getCell(1).value ?? '')));
    const i = rows.findIndex((t) => t.startsWith('１　防火管理者の選任について'));
    const j = rows.findIndex((t) => t.startsWith('２　消火器について'));
    expect(rows.slice(i, j).some((t) => t.includes('【'))).toBe(false);
    expect(rows.slice(i, j)).toContain('　　　・選任届なし');
    expect(rows.slice(j)).toContain('　　　【本館】');
  });

  it('現場チェックの不備(階・種類・場所)を指導事項の「・場所」に書く(判定で書いたメモはその後)', async () => {
    let c = createCase(site, [a], meta);
    const k = entryKey('a', 'EQ-001');
    c = addFloorDefect(c, k, { floor: '2', place: '事務所', kind: '未設置', memo: '' });
    c = updateEntry(c, k, { result: 'nonCompliant', memo: '屋上' });
    const rows: string[] = [];
    (await load(c)).getWorksheet('指導事項')!.eachRow((row) => rows.push(String(row.getCell(1).value ?? '')));
    const i = rows.findIndex((t) => t.startsWith('１　消火器について'));
    expect(rows.slice(i + 2, i + 4)).toEqual(['　　　・２階 事務所', '　　　・屋上']);
  });

  it('wrapHanging:句読点を行頭に置かず、2行目以降に rest を付ける', () => {
    expect(wrapHanging('あいう、え', '　', '', 4)).toEqual(['　あいう、', 'え']);
    expect(wrapHanging('あいうえおかきく', '　　', '　', 4)).toEqual(['　　あい', '　うえお', '　かきく']);
  });

  it('選んだ指導文を選んだ順に記載し、改行を含む文は行ごとに字下げする(未選択は標準の指導文)', async () => {
    let c = createCase(site, [a], meta);
    c = updateEntry(c, entryKey('a', 'EQ-001'), {
      result: 'nonCompliant',
      memo: '2階',
      instructions: ['消火器は、床面から１．５メートル以下の箇所に設けること。', '前段の文。\n（イ）後段の文。', '  '],
    });
    c = updateEntry(c, entryKey('a', 'FR-001'), { result: 'nonCompliant', instructions: [] });
    const f = collectFindings(c);
    expect(f[0].instructions).toEqual(['消火器は、床面から１．５メートル以下の箇所に設けること。', '前段の文。\n（イ）後段の文。']);
    expect(f[1].instructions).toEqual([
      'カーテン・じゅうたん等の防炎対象物品は、防炎性能を有し、かつ、防炎表示が付されたものとすること。',
    ]);
    const g = texts((await load(c)).getWorksheet('指導事項')!);
    const i1 = g.indexOf('　　消火器は、床面から1.5メートル以下の箇所に設けること。');
    expect(i1).toBeGreaterThan(-1);
    expect(g[i1 + 1]).toBe('　　前段の文。');
    expect(g[i1 + 2]).toBe('　　（イ）後段の文。');
    // 1棟の案件は棟名を書かず、メモを場所として並べる
    expect(g[i1 + 3]).toBe('　　　・２階');
    expect(g.some((t) => t.includes('【'))).toBe(false);
    expect(g).not.toContain('　　建物火災に適応する消火器具を消防法令に定める技術上の基準により設置すること。');
  });

  it('writes the improvement plan (様式第7号) with one row per finding plus blanks', async () => {
    let c = createCase(site, [a], meta);
    c = updateEntry(c, entryKey('a', 'FR-001'), { result: 'nonCompliant' });
    c = updateEntry(c, entryKey('a', 'EQ-001'), { result: 'nonCompliant' });
    const ws = (await load(c)).getWorksheet('改善計画・結果報告書')!;
    const t = texts(ws);
    expect(t).toContain('　高知市中央消防署長　　様');
    expect(t).toContain('〇〇ビル');
    expect(t).toContain('代表取締役　高知　太郎');
    expect(t).toContain('　令和８年11月27日の消防法第４条に基づく指導事項の改修について、下記のとおり報告します。');
    expect(t).toContain('消火器について');
    expect(t).toContain('防炎物品の使用について');
    // 担当者氏名は査察員(検査員の1人目)
    let signer = '';
    ws.eachRow((row) => row.getCell(5).value === '担当者氏名' && (signer = String(row.getCell(8).value)));
    expect(signer).toBe('消防司令補　消防　太郎');
    // 結合セルは各セルが同じ値を返すため、行単位で数える
    let boxes = 0;
    ws.eachRow((row) => row.getCell(8).value === '□ 改修済  □ 改修計画' && boxes++);
    expect(boxes).toBe(7); // 指導事項2件でも最低7枠(いま使っている様式と同じ)
    // 枠の高さはすべて同じ(指導事項のある枠と空欄の枠で変えない)
    const heights = new Set<number | undefined>();
    ws.eachRow((row) => {
      if (row.getCell(8).value === '□ 改修済  □ 改修計画') {
        heights.add(row.height);
        heights.add(ws.getRow(row.number - 1).height);
      }
    });
    expect(heights.size).toBe(1);
  });

  it('改善計画の指導事項は項目名のみ(棟名は書かない)で、2行に収まる字体の大きさ', async () => {
    let c = createCase(site, [a, b], meta);
    c = updateEntry(c, entryKey('b', 'EV-001'), { result: 'nonCompliant' });
    const ws = (await load(c)).getWorksheet('改善計画・結果報告書')!;
    let cell: ExcelJS.Cell | undefined;
    ws.eachRow((row) => {
      // 結合の下の行も同じ値を返すので、最初の行(結合の左上)を使う
      if (!cell && row.getCell(2).value === '廊下・階段・避難口の物件存置について') cell = row.getCell(2);
    });
    expect(cell).toBeDefined();
    expect(texts(ws).some((t) => t.includes('倉庫棟'))).toBe(false);
    // 字体の大きさは書き出す前のブックで確かめる(ExcelJS は読み込み時に 10.5 を 10 に丸める)
    const direct = buildWorkbook(ExcelJS, c).getWorksheet('改善計画・結果報告書')!;
    expect(direct.getCell(cell!.address).font.size).toBe(10.5);
    // 番号は枠の中央(縦横とも)
    expect(direct.getCell(cell!.row, 1).alignment).toMatchObject({ horizontal: 'center', vertical: 'middle' });
    // 指導事項は枠の上下の中央
    expect(direct.getCell(cell!.address).alignment).toMatchObject({ vertical: 'middle' });
  });

  it('keeps two spare rows when there are many findings', async () => {
    let c = createCase(site, [a], meta);
    for (const id of ['FM-001', 'FM-002', 'FM-003', 'NT-001', 'EQ-001', 'FR-001']) {
      c = updateEntry(c, entryKey('a', id), { result: 'nonCompliant' });
    }
    const ws = (await load(c)).getWorksheet('改善計画・結果報告書')!;
    let boxes = 0;
    ws.eachRow((row) => row.getCell(8).value === '□ 改修済  □ 改修計画' && boxes++);
    expect(boxes).toBe(8); // 6件+予備2行
  });
});
