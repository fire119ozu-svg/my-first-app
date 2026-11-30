import { describe, expect, it } from 'vitest';
import { CHECKLIST_ITEMS } from '../data/checklistItems';
import { INSTRUCTIONS, instructionFor } from '../data/instructions';
import { EQUIPMENT_OPTIONS } from '../data/labels';
import { makeBuilding } from '../test/fixtures';
import { formatCitation, stationOf, toOfficialDigits, toWareki } from './officialFormat';

describe('official form formatting', () => {
  it('converts to the Japanese era', () => {
    expect(toWareki('2026-11-27')).toBe('令和8年11月27日');
    expect(toWareki('2019-05-01')).toBe('令和元年5月1日');
    expect(toWareki('2019-04-30')).toBe('平成31年4月30日');
  });

  it('formats citations like the sample (法・令・規則)', () => {
    expect(
      formatCitation([
        { law: '消防法', article: '第17条', verified: true },
        { law: '消防法施行令', article: '第10条', verified: true },
        { law: '消防法施行規則', article: '第6条〜第9条', verified: true },
      ]),
    ).toBe('法第17条、令第10条、規則第6条から第9条');
    expect(formatCitation([{ law: '高知市火災予防条例', article: '第3条の4', verified: true }])).toBe('火災予防条例第3条の4');
  });

  it('extracts the fire station from the department', () => {
    expect(stationOf('高知市中央消防署庶務予防係')).toBe('高知市中央消防署');
    expect(stationOf('予防課')).toBe('');
  });

  it('has a standard instruction for every checklist item', () => {
    // 状況で文を選ぶ項目は、どちらの場合も文になっていること
    const cases = [
      makeBuilding({ usage: '15', installedEquipment: [] }),
      makeBuilding({ usage: '3ロ', installedEquipment: EQUIPMENT_OPTIONS.map((o) => o.value) }),
    ];
    for (const item of CHECKLIST_ITEMS) {
      for (const b of cases) expect(instructionFor(item.id, b), item.id).toMatch(/こと。$/);
    }
    expect(Object.keys(INSTRUCTIONS).sort()).toEqual(CHECKLIST_ITEMS.map((i) => i.id).sort());
  });

  it('1桁の数字は全角、2桁以上は半角にする', () => {
    expect(toOfficialDigits('令和8年11月30日')).toBe('令和８年11月30日');
    expect(toOfficialDigits('消防法第４条・第17条の3の3')).toBe('消防法第４条・第17条の３の３');
    expect(toOfficialDigits('高知市本町１丁目12番3号')).toBe('高知市本町１丁目12番３号');
    expect(toOfficialDigits('ＴＥＬ　088-856-9902')).toBe('ＴＥＬ　088-856-9902');
    expect(toOfficialDigits('第１２３係')).toBe('第123係');
    expect(toOfficialDigits('1,000㎡・1.5m・延べ5000㎡')).toBe('1,000㎡・1.5m・延べ5000㎡');
    expect(toOfficialDigits('数字なし')).toBe('数字なし');
  });

  it('指導文は例文集のとおり、設置済みかどうか・特定防火対象物かどうかで使い分ける', () => {
    const none = makeBuilding({ usage: '15', installedEquipment: [] });
    const installed = makeBuilding({ usage: '15', installedEquipment: ['extinguisher', 'autoFireAlarm'] });
    expect(instructionFor('EQ-001', none)).toBe('建物火災に適応する消火器具を消防法令に定める技術上の基準により設置すること。');
    expect(instructionFor('EQ-001', installed)).toBe('消火器は、消防法令に定める技術上の基準に適合するよう改修整備すること。');
    expect(instructionFor('EQ-004', installed)).toBe('自動火災報知設備は、消防法令に定める技術上の基準に適合するよう改修整備すること。');
    expect(instructionFor('NT-005', makeBuilding({ usage: '3ロ' }))).toContain('１年に１回所轄の消防署長に報告すること。');
    expect(instructionFor('NT-005', none)).toContain('３年に１回所轄の消防署長に報告すること。');
    expect(instructionFor('XX-999', none)).toBe('');
  });
});
