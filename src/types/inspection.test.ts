import { describe, expect, it } from 'vitest';
import { checkResultLabel, isCompliant, resultOptions } from './inspection';
import { getChecklistItem } from '../data/checklistItems';

describe('適法未設', () => {
  it('火災通報装置は「任意」の代わりに適と否の間へ「適法未設」を置く', () => {
    const eq005 = getChecklistItem('EQ-005')!;
    expect(resultOptions(eq005).map((r) => checkResultLabel(r, eq005.category))).toEqual(['適', '適法未設', '否']);
    const eq001 = getChecklistItem('EQ-001')!;
    expect(resultOptions(eq001).map((r) => checkResultLabel(r, eq001.category))).toEqual(['適', '否', '任意']);
  });
  it('以前に「任意」を選んだ火災通報装置は、その判定のボタンも出して選び直せる', () => {
    expect(resultOptions(getChecklistItem('EQ-005')!, 'notApplicable')).toEqual([
      'compliant', 'compliantNotInstalled', 'nonCompliant', 'notApplicable',
    ]);
  });
  it('適法未設は適と同じ扱い', () => {
    expect(isCompliant('compliantNotInstalled')).toBe(true);
    expect(isCompliant('compliant')).toBe(true);
    expect(isCompliant('notApplicable')).toBe(false);
  });
});

describe('checkResultLabel', () => {
  it('消防用設備等の項目は「該当なし」を「任意」と表示する', () => {
    expect(checkResultLabel('notApplicable', 'equipment')).toBe('任意');
    expect(checkResultLabel('compliant', 'equipment')).toBe('適');
    expect(checkResultLabel('nonCompliant', 'equipment')).toBe('否');
  });
  it('届出など他の分類は「該当なし」のまま', () => {
    expect(checkResultLabel('notApplicable', 'notification')).toBe('該当なし');
    expect(checkResultLabel('notApplicable', 'fireManagement')).toBe('該当なし');
    expect(checkResultLabel('notApplicable')).toBe('該当なし');
  });
});
