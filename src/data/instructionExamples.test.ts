import { describe, expect, it } from 'vitest';
import { CHECKLIST_ITEMS } from './checklistItems';
import { INSTRUCTION_EXAMPLE_GROUPS, examplesFor } from './instructionExamples';

describe('指示文例', () => {
  const all = INSTRUCTION_EXAMPLE_GROUPS.flatMap((g) => g.examples);

  it('すべて「〜こと。」などの文で、根拠法令の括弧書きは含まない', () => {
    for (const e of all) {
      expect(e.text, e.text).toMatch(/。$/);
      expect(e.text, e.text).not.toMatch(/[（(][^（）()]*(消防法|条例|規則)[^（）()]*[）)]。?$/);
      expect(e.text, e.text).not.toContain('，');
    }
  });

  it('項目の紐付けは存在するチェック項目のID', () => {
    const ids = new Set(CHECKLIST_ITEMS.map((i) => i.id));
    for (const e of all) for (const id of e.items) expect(ids.has(id), id).toBe(true);
  });

  it('項目ごとの例文を例文集の順に返す', () => {
    const eq1 = examplesFor('EQ-001');
    expect(eq1[0]).toBe('建物火災に適応する消火器具を消防法令に定める技術上の基準により設置すること。');
    expect(eq1).toContain('消火器は、消防法令に定める技術上の基準に適合するよう改修整備すること。');
    expect(eq1).toContain('消火器は、型式承認が失効しているので、技術上の規格に適合したものに取り替えること。');
    expect(examplesFor('FR-001')).toEqual([]);
  });
});
