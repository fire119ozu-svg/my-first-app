import { describe, expect, it } from 'vitest';
import { checkResultLabel } from './inspection';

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
