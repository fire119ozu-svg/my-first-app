import { describe, expect, it } from 'vitest';
import { makeBuilding } from '../test/fixtures';
import { floorEquipmentMark, requiredOnFloor } from './floorRequirements';

/** 15項・地上8階地下1階・延べ6000㎡(記入例に近い事務所ビル) */
const office = makeBuilding({
  usage: '15', floorsAbove: 8, floorsBelow: 1, totalFloorArea: 6000, capacity: 400,
  floorAreas: { B1: 1100, '1': 700, '2': 700, '3': 700, '4': 600, '5': 550, '6': 550, '7': 550, '8': 550 },
  floorCapacities: { B1: 20, '1': 60, '2': 60, '3': 60, '4': 50, '5': 50, '6': 50, '7': 30, '8': 20 },
});

describe('階ごとの設置基準', () => {
  it('消火器:棟全体の基準(15項300㎡)で全階', () => {
    expect(['B1', '1', '8'].map((f) => requiredOnFloor(office, 'extinguisher', f))).toEqual([true, true, true]);
  });

  it('消火器:棟全体の基準に当たらなくても、地階・3階以上で50㎡以上の階は要', () => {
    const small = makeBuilding({ usage: '15', floorsAbove: 3, floorsBelow: 0, totalFloorArea: 200, floorAreas: { '1': 80, '2': 80, '3': 40 } });
    expect(['1', '2', '3'].map((f) => requiredOnFloor(small, 'extinguisher', f))).toEqual([false, false, false]);
    const b = { ...small, floorAreas: { '1': 70, '2': 70, '3': 60 } };
    expect(['1', '2', '3'].map((f) => requiredOnFloor(b, 'extinguisher', f))).toEqual([false, false, true]);
  });

  it('屋内消火栓:15項は延べ1000㎡で全階、地階・4階以上は200㎡以上の階', () => {
    expect(requiredOnFloor(office, 'indoorHydrant', '1')).toBe(true);
    const b = makeBuilding({ usage: '15', floorsAbove: 5, totalFloorArea: 900, floorAreas: { '1': 100, '2': 100, '3': 100, '4': 300, '5': 150 } });
    expect(['1', '4', '5'].map((f) => requiredOnFloor(b, 'indoorHydrant', f))).toEqual([false, true, false]);
  });

  it('スプリンクラー:11階以上の棟は11階以上の階のみ', () => {
    const tall = makeBuilding({ usage: '15', floorsAbove: 12, totalFloorArea: 9000 });
    expect(['10', '11', '12'].map((f) => requiredOnFloor(tall, 'sprinkler', f))).toEqual([false, true, true]);
  });

  it('自動火災報知設備:15項は延べ1000㎡で全階', () => {
    expect(requiredOnFloor(office, 'autoFireAlarm', 'B1')).toBe(true);
    const b = makeBuilding({ usage: '15', floorsAbove: 4, totalFloorArea: 900, floorAreas: { '1': 300, '2': 200, '3': 300 } });
    expect(['1', '2', '3'].map((f) => requiredOnFloor(b, 'autoFireAlarm', f))).toEqual([false, false, true]);
  });

  it('避難器具:15項は3階以上・地階で150人以上の階、1階は除く', () => {
    const b = { ...office, floorCapacities: { B1: 10, '1': 200, '2': 200, '3': 150, '4': 100 } };
    expect(['B1', '1', '2', '3', '4'].map((f) => requiredOnFloor(b, 'evacuationDevice', f))).toEqual([false, false, false, true, false]);
  });

  it('連結送水管(3階以上)・連結散水(地階)・非常コンセント(11階以上)', () => {
    expect(['2', '3'].map((f) => requiredOnFloor(office, 'standpipe', f))).toEqual([false, true]);
    expect(['B1', '1'].map((f) => requiredOnFloor(office, 'connectedSprinkler', f))).toEqual([true, false]);
    expect(requiredOnFloor(office, 'emergencyOutlet', '8')).toBe(false);
  });

  it('記号:義務あり=要(設置済みなら有)、義務なしで設置済み=任・有', () => {
    const b = { ...office, installedEquipment: ['indoorHydrant' as const, 'sprinkler' as const] };
    expect(floorEquipmentMark(b, 'indoorHydrant', '1')).toEqual({ standard: '要', current: '有' });
    expect(floorEquipmentMark(b, 'autoFireAlarm', '1')).toEqual({ standard: '要', current: '' });
    expect(floorEquipmentMark(b, 'sprinkler', '1')).toEqual({ standard: '任', current: '有' });
    expect(floorEquipmentMark(b, 'emergencyOutlet', '1')).toBeNull();
  });
});

describe('消防用水(敷地面積)', () => {
  it('敷地面積20000㎡以上で1・2階の合計が基準以上なら1階の欄に「要」', () => {
    const b = makeBuilding({ usage: '12イ', totalFloorArea: 6000, floorsAbove: 2, floorAreas: { '1': 3000, '2': 3000 } });
    expect(requiredOnFloor(b, 'fireWater', '1', { siteArea: 25000 })).toBe(true);
    expect(requiredOnFloor(b, 'fireWater', '2', { siteArea: 25000 })).toBe(false);
    expect(requiredOnFloor(b, 'fireWater', '1')).toBe(false);
    expect(floorEquipmentMark(b, 'fireWater', '1', { siteArea: 25000 })).toEqual({ standard: '要', current: '' });
  });
});
