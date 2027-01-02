import { describe, expect, it } from 'vitest';
import { getChecklistItem } from '../data/checklistItems';
import { makeBuilding } from '../test/fixtures';
import { addFloorDefect, createCase, entryKey, judgeFromField, removeFloorDefect, updateEntry } from './inspectionCase';
import { defectLine, entryNoteLines, isPreCheck, isWholeBuilding } from './phases';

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

  it('不備の行:階・種類・メモ', () => {
    expect(defectLine({ id: '1', floor: '2', kind: '未設置', memo: '電気室' })).toBe('2階 未設置(電気室)');
    expect(defectLine({ id: '1', floor: 'B1', kind: '', memo: '倉庫' })).toBe('地下1階(倉庫)');
    expect(defectLine({ id: '1', floor: '', kind: '届出なし', memo: '' })).toBe('届出なし');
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
    expect(entryNoteLines(c.entries[k1])).toEqual(['2階 未設置(事務所)', '3階 障害物']);
    c = removeFloorDefect(c, k1, c.entries[k1].floorDefects![1].id);
    expect(c.entries[k1].floorDefects).toHaveLength(1);
    c = updateEntry(c, k3, { result: 'nonCompliant' });
    c = judgeFromField(c, [k1, k2, k3]);
    expect(c.entries[k1].result).toBe('nonCompliant');
    expect(c.entries[k2].result).toBe('compliant');
    expect(c.entries[k3].result).toBe('nonCompliant');
  });
});
