import { describe, expect, it } from 'vitest';
import { getChecklistItem } from '../data/checklistItems';
import { makeBuilding } from '../test/fixtures';
import { addEquipmentRecord, addFloorDefect, addPhotoToOpening, createCase, moveEntryPhotoToRecord, moveEquipmentPhoto, moveRecordPhotoToEntry, entryKey, judgeFromField, removeFloorDefect, setOpeningRecord, updateEntry } from './inspectionCase';
import { defectLine, entryNoteLines, guidanceLines, isPreCheck, isWholeBuilding } from './phases';
import type { OpeningFloorRecord } from '../types/inspection';

const item = (id: string) => getChecklistItem(id)!;

describe('事前チェック・現場チェックの分け方', () => {
  it('防火管理と届出は事前チェック。火気の設置届・少量危険物・指定可燃物の届出は現場で棟全体', () => {
    expect(isPreCheck(item('FM-001'))).toBe(true);
    expect(isPreCheck(item('NT-001'))).toBe(true);
    expect(isPreCheck(item('NT-005'))).toBe(true);
    for (const id of ['NT-002', 'NT-003', 'NT-004']) {
      expect(isPreCheck(item(id))).toBe(false);
      expect(isWholeBuilding(item(id))).toBe(true);
    }
    for (const id of ['EQ-001', 'EV-001', 'FU-001', 'HZ-001', 'FR-001']) expect(isPreCheck(item(id))).toBe(false);
  });

  it('不備の行(種類も):階 場所:種類(内容)', () => {
    expect(defectLine({ id: '1', floor: '1', place: '事務室前', kind: '標識・表示', memo: '表示灯球切れ' })).toBe('1階 事務室前:標識・表示(表示灯球切れ)');
    expect(defectLine({ id: '1', floor: 'B1', kind: '', memo: '倉庫' })).toBe('地下1階:倉庫');
    expect(defectLine({ id: '1', floor: '', kind: '届出なし', memo: '' })).toBe('届出なし');
  });

  it('指導事項の行:階 場所(内容)。種類は書かず、同じ階・場所は1行に', () => {
    const e = {
      buildingId: 'b', itemId: 'EQ-002', result: null, memo: '屋上', updatedAt: '',
      floorDefects: [
        { id: '1', floor: '1', place: '事務室前', kind: '標識・表示', memo: '表示灯球切れ' },
        { id: '2', floor: '1', place: '事務室前 ', kind: '障害物', memo: '障害物' },
        { id: '3', floor: '2', place: '', kind: '未設置', memo: '' },
      ],
    };
    expect(guidanceLines(e)).toEqual(['1階 事務室前(表示灯球切れ、障害物)', '2階', '屋上']);
  });
});

describe('現場の不備と適否判定', () => {
  const b = makeBuilding({ id: 'b', label: '本館', usage: '3ロ', totalFloorArea: 600, floorsAbove: 3, capacity: 150 });
  it('不備を追加・削除し、未判定は現場の記録で判定する(判定済みは変えない)', () => {
    let c = createCase({ name: 'x' } as never, [b], {} as never);
    const k1 = entryKey('b', 'EQ-001');
    const k2 = entryKey('b', 'EV-001');
    const k3 = entryKey('b', 'FU-001');
    c = addFloorDefect(c, k1, { floor: '2', kind: '未設置', memo: '事務所' });
    c = addFloorDefect(c, k1, { floor: '3', kind: '障害物', memo: '' });
    expect(entryNoteLines(c.entries[k1])).toEqual(['2階:未設置(事務所)', '3階:障害物']);
    c = removeFloorDefect(c, k1, c.entries[k1].floorDefects![1].id);
    expect(c.entries[k1].floorDefects).toHaveLength(1);
    c = updateEntry(c, k3, { result: 'nonCompliant' });
    c = judgeFromField(c, [k1, k2, k3]);
    expect(c.entries[k1].result).toBe('nonCompliant');
    expect(c.entries[k2].result).toBe('compliant');
    expect(c.entries[k3].result).toBe('nonCompliant');
  });
});

describe('現場チェックの有効開口部', () => {
  const opening = (width?: number): OpeningFloorRecord => ({
    id: 'o1', floor: '2', floorArea: 300, memo: '', photoIds: [], photoCaptions: {},
    openings: width === undefined ? [] : [{ id: 'w', direction: 'N' as never, location: '', kind: 'full' as const, width, height: 200, count: 1, photoIds: [], photoCaptions: {} }],
  });
  it('1階分を差し替え、無窓階が新たに出たら「無窓階あり」をオン(オフにはしない)', () => {
    const b = makeBuilding({ hasWindowlessFloor: false });
    let c = createCase({ name: 'x', address: '' } as never, [b], { inspectionDate: '2026-12-03', inspectors: [], office: { department: '', phone: '' } });
    c = setOpeningRecord(c, b.id, '2', opening(), true);
    expect(c.buildings[0].openingRecords.map((r) => r.floor)).toEqual(['2']);
    expect(c.buildings[0].hasWindowlessFloor).toBe(true);
    c = setOpeningRecord(c, b.id, '2', null, false);
    expect(c.buildings[0].openingRecords).toEqual([]);
    expect(c.buildings[0].hasWindowlessFloor).toBe(true);
  });

  it('写真を別の階の記録(全景・開口部)へ移す', () => {
    const b = makeBuilding({ openingRecords: [{ ...opening(100), id: 'r3', floor: '3' }] });
    let c = createCase({ name: 'x', address: '' } as never, [b], { inspectionDate: '2026-12-03', inspectors: [], office: { department: '', phone: '' } });
    c = addPhotoToOpening(c, b.id, '3', 'w', 'p1', '北面');
    expect(c.buildings[0].openingRecords[0].openings[0].photoIds).toEqual(['p1']);
    expect(c.buildings[0].openingRecords[0].openings[0].photoCaptions).toEqual({ p1: '北面' });
    c = addPhotoToOpening(c, b.id, '3', undefined, 'p2', '');
    expect(c.buildings[0].openingRecords[0].photoIds).toEqual(['p2']);
  });
});

describe('設備等の記録の写真', () => {
  it('別の設備・別の階の記録へ移す(コメントも)', () => {
    const b = makeBuilding();
    let c = createCase({ name: 'x', address: '' } as never, [b], { inspectionDate: '2026-12-03', inspectors: [], office: { department: '', phone: '' } });
    const k1 = entryKey(b.id, 'FU-005');
    const k2 = entryKey(b.id, 'HZ-001');
    c = addEquipmentRecord(c, k1, { floor: '1', place: '電気室', date: '', number: '', photoIds: ['p1'], photoCaptions: { p1: 'キュービクル' } });
    c = addEquipmentRecord(c, k2, { floor: '2', place: '倉庫', date: '', number: '' });
    const from = c.entries[k1].equipmentRecords![0].id;
    const to = c.entries[k2].equipmentRecords![0].id;
    c = moveEquipmentPhoto(c, { key: k1, recordId: from }, { key: k2, recordId: to }, 'p1');
    expect(c.entries[k1].equipmentRecords![0].photoIds).toEqual([]);
    expect(c.entries[k2].equipmentRecords![0].photoIds).toEqual(['p1']);
    expect(c.entries[k2].equipmentRecords![0].photoCaptions).toEqual({ p1: 'キュービクル' });
  });

  it('記録の写真と項目の写真(不備など)を入れ替える。項目の写真には階の名前を付ける', () => {
    const b = makeBuilding();
    let c = createCase({ name: 'x', address: '' } as never, [b], { inspectionDate: '2026-12-03', inspectors: [], office: { department: '', phone: '' } });
    const k = entryKey(b.id, 'FU-005');
    c = addEquipmentRecord(c, k, { floor: '2', place: '電気室', date: '', number: '', photoIds: ['p1'], photoCaptions: { p1: '盤' } });
    const rec = c.entries[k].equipmentRecords![0].id;
    c = moveRecordPhotoToEntry(c, k, rec, 'p1', '2階');
    expect(c.entries[k].equipmentRecords![0].photoIds).toEqual([]);
    expect(c.entries[k].photoIds).toEqual(['p1']);
    expect(c.entries[k].photoCaptions).toEqual({ p1: '2階 盤' });
    c = moveEntryPhotoToRecord(c, k, 'p1', { key: k, recordId: rec });
    expect(c.entries[k].photoIds).toEqual([]);
    expect(c.entries[k].equipmentRecords![0].photoIds).toEqual(['p1']);
    expect(c.entries[k].equipmentRecords![0].photoCaptions).toEqual({ p1: '2階 盤' });
  });
});
