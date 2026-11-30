import { beforeEach, describe, expect, it } from 'vitest';
import { addCustomInstruction, loadCustomInstructions, removeCustomInstruction } from './customInstructions';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

beforeEach(() => {
  (globalThis as { localStorage?: unknown }).localStorage = new MemoryStorage();
});

describe('自分で追加した指導文', () => {
  it('項目ごとに追加・読み込み・削除できる(重複・空白は追加しない)', () => {
    expect(loadCustomInstructions('EQ-001')).toEqual([]);
    addCustomInstruction('EQ-001', ' 消火器の設置位置を変更すること。 ');
    addCustomInstruction('EQ-001', '消火器の設置位置を変更すること。');
    addCustomInstruction('EQ-001', '   ');
    addCustomInstruction('EQ-004', '感知器を交換すること。');
    expect(loadCustomInstructions('EQ-001')).toEqual(['消火器の設置位置を変更すること。']);
    expect(loadCustomInstructions('EQ-004')).toEqual(['感知器を交換すること。']);
    expect(removeCustomInstruction('EQ-001', '消火器の設置位置を変更すること。')).toEqual([]);
    expect(loadCustomInstructions('EQ-004')).toEqual(['感知器を交換すること。']);
  });

  it('壊れた値は無視する', () => {
    localStorage.setItem('customInstructions:v1', '{壊れた');
    expect(loadCustomInstructions('EQ-001')).toEqual([]);
    localStorage.setItem('customInstructions:v1', JSON.stringify({ 'EQ-001': ['a。', 1, ''], x: 'y' }));
    expect(loadCustomInstructions('EQ-001')).toEqual(['a。']);
    expect(loadCustomInstructions('x')).toEqual([]);
  });
});
