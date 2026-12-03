import { describe, expect, it } from 'vitest';
import { EQUIPMENT_OPTIONS } from '../data/labels';
import { makeBuilding } from '../test/fixtures';
import type { BuildingInfo } from '../types/inspection';
import { evaluateCondition, extractChecklistItems, isSpecifiedBuilding } from './extractChecklist';

const building = makeBuilding;

const ids = (b: BuildingInfo) => extractChecklistItems(b).map((i) => i.id);

describe('evaluateCondition', () => {
  it('evaluates numeric thresholds as "以上"', () => {
    const b = building({ totalFloorArea: 300 });
    expect(evaluateCondition({ type: 'totalFloorArea', gte: 300 }, b)).toBe(true);
    expect(evaluateCondition({ type: 'totalFloorArea', gte: 301 }, b)).toBe(false);
  });

  it('combines and / or / not', () => {
    const b = building({ capacity: 40, floorsAbove: 3 });
    expect(
      evaluateCondition(
        {
          type: 'and',
          conditions: [
            { type: 'capacity', gte: 30 },
            { type: 'not', condition: { type: 'floorsAbove', gte: 4 } },
          ],
        },
        b,
      ),
    ).toBe(true);
    expect(evaluateCondition({ type: 'or', conditions: [] }, b)).toBe(false);
  });
});

describe('isSpecifiedBuilding', () => {
  it('treats 16項 with a specified sub-usage as specified', () => {
    expect(isSpecifiedBuilding(building({ usage: '16ロ', subUsages: ['15', '5ロ'] }))).toBe(false);
    expect(isSpecifiedBuilding(building({ usage: '16イ', subUsages: ['15', '3ロ'] }))).toBe(true);
  });
});

describe('extractChecklistItems', () => {
  it('small restaurant with kitchen', () => {
    const r = ids(
      building({
        usage: '3ロ',
        totalFloorArea: 120,
        floorsAbove: 2,
        capacity: 40,
        facilities: ['kitchen'],
      }),
    );
    expect(r).toContain('FM-001'); // 特定 30人以上
    expect(r).toContain('EQ-001'); // 3項+火気 → 消火器
    expect(r).toContain('FU-001'); // 厨房設備
    expect(r).not.toContain('EQ-004'); // 300㎡未満 → 自火報なし
  });

  it('office 800㎡ does not require hydrant or fire alarm', () => {
    const r = ids(building({ usage: '15', totalFloorArea: 800, floorsAbove: 3, capacity: 60 }));
    expect(r).toContain('FM-001');
    expect(r).not.toContain('EQ-002');
    expect(r).not.toContain('EQ-004');
  });

  it('installed equipment is checked even if not legally required', () => {
    const r = ids(building({ usage: '15', totalFloorArea: 100, installedEquipment: ['autoFireAlarm'] }));
    expect(r).toContain('EQ-004');
    expect(r).toContain('NT-005');
  });

  it('nursing home 6ロ', () => {
    const r = ids(building({ usage: '6ロ', totalFloorArea: 400, floorsAbove: 2, capacity: 25 }));
    for (const id of ['FM-001', 'EQ-003', 'EQ-004', 'EQ-005', 'EQ-007', 'FR-001']) {
      expect(r).toContain(id);
    }
  });

  it('composite building inherits sub-usage requirements', () => {
    const r = ids(
      building({ usage: '16イ', subUsages: ['3ロ', '15'], totalFloorArea: 200, capacity: 40 }),
    );
    expect(r).toContain('EV-004'); // 3項の客席・定員
    expect(r).toContain('FR-001');
  });

  it('connected sprinkler is extracted when installed and placed after standpipe', () => {
    const r = ids(
      building({ usage: '15', totalFloorArea: 8000, floorsAbove: 7, floorsBelow: 1, installedEquipment: ['connectedSprinkler'] }),
    );
    expect(r).toContain('EQ-015');
    expect(r.indexOf('EQ-015')).toBe(r.indexOf('EQ-010') + 1);
    expect(ids(building({ usage: '15', totalFloorArea: 8000, floorsBelow: 1 }))).not.toContain('EQ-015');
  });

  it('returns items in category order', () => {
    const items = extractChecklistItems(building({ usage: '4', totalFloorArea: 5000, capacity: 500 }));
    const cats = items.map((i) => i.category);
    expect(cats.indexOf('fireManagement')).toBeLessThan(cats.indexOf('equipment'));
    expect(cats.lastIndexOf('fireManagement')).toBeLessThan(cats.indexOf('notification'));
  });
});

describe('設置済みの消防用設備等', () => {
  it('選択肢のどれを選んでも、その設備の維持管理の項目が抽出される', () => {
    // 設置義務の無い小規模な建物(15項・100㎡・1階)で、設備を1つだけ選ぶ
    const base = ids(building({ usage: '15', totalFloorArea: 100, floorsAbove: 1 }));
    for (const { value, label } of EQUIPMENT_OPTIONS) {
      const r = ids(building({ usage: '15', totalFloorArea: 100, floorsAbove: 1, installedEquipment: [value] }));
      const added = r.filter((id) => !base.includes(id) && id.startsWith('EQ-'));
      expect(added.length, label).toBeGreaterThan(0);
    }
  });

  it('特殊消火設備・消防用水を選ぶと抽出される', () => {
    expect(ids(building({ installedEquipment: ['specialExtinguishing'] }))).toContain('EQ-016');
    expect(ids(building({ installedEquipment: ['fireWater'] }))).toContain('EQ-017');
    expect(ids(building({ isHighRise: true, totalFloorArea: 25000, floorsAbove: 12 }))).toContain('EQ-017');
  });

  it('消防用水は敷地面積20000㎡以上で1・2階の床面積の合計が基準以上(構造で15000/10000/5000㎡)', () => {
    const big = { siteArea: 20000 };
    const ext = (b: BuildingInfo, site = big) => extractChecklistItems(b, undefined, site).map((i) => i.id);
    const b = (o: Partial<BuildingInfo> = {}) =>
      building({ usage: '12イ', totalFloorArea: 9000, floorsAbove: 3, floorAreas: { '1': 3000, '2': 3000, '3': 3000 }, ...o });
    expect(ext(b())).toContain('EQ-017'); // その他・未選択:5000㎡
    expect(ext(b(), { siteArea: 19999 })).not.toContain('EQ-017');
    expect(ext(b({ structure: 'fireResistant' }))).not.toContain('EQ-017'); // 10000㎡
    expect(ext(b({ structure: 'fireResistant', floorAreas: { '1': 5000, '2': 5000, '3': 1000 } }))).toContain('EQ-017');
    expect(ext(b({ structure: 'fireResistantFinish', floorAreas: { '1': 7000, '2': 7000, '3': 1000 } }))).not.toContain('EQ-017');
    // 床面積が未入力:地上2階以下は延べ面積で判定、3階以上は判定しない
    expect(ext(b({ floorAreas: {}, floorsAbove: 2, totalFloorArea: 6000 }))).toContain('EQ-017');
    expect(ext(b({ floorAreas: {} }))).not.toContain('EQ-017');
    // 敷地面積が未入力なら従来どおり
    expect(ids(b())).not.toContain('EQ-017');
  });

describe('地階の床面積による判定(各階の床面積を入力した場合)', () => {
  const base = { usage: '15' as const, totalFloorArea: 1500, floorsAbove: 2, floorsBelow: 2, capacity: 30 };
  it('連結散水設備は地階の床面積の合計700㎡以上', () => {
    expect(ids(building({ ...base, floorAreas: { B1: 400, B2: 300, '1': 400, '2': 400 } }))).toContain('EQ-015');
    expect(ids(building({ ...base, floorAreas: { B1: 400, B2: 299, '1': 400, '2': 400 } }))).not.toContain('EQ-015');
    // 地下階数を減らした場合、範囲外の階は数えない
    expect(ids(building({ ...base, floorsBelow: 1, floorAreas: { B1: 400, B2: 300 } }))).not.toContain('EQ-015');
  });
  it('ガス漏れ火災警報設備は特定防火対象物の地階の合計1000㎡以上', () => {
    expect(ids(building({ ...base, usage: '4', floorAreas: { B1: 600, B2: 400 } }))).toContain('EQ-014');
    expect(ids(building({ ...base, floorAreas: { B1: 600, B2: 400 } }))).not.toContain('EQ-014');
  });
  it('自動火災報知設備は床面積300㎡以上の地階がある場合', () => {
    const small = { ...base, totalFloorArea: 900 };
    expect(ids(building({ ...small, floorAreas: { B1: 300 } }))).toContain('EQ-004');
    expect(ids(building({ ...small, floorAreas: { B1: 299, B2: 299 } }))).not.toContain('EQ-004');
  });
});
});

describe('屋内消火栓設備の基準面積の緩和(令第11条第2項)', () => {
  const b = { usage: '5ロ' as const, totalFloorArea: 866.74, floorsAbove: 3, capacity: 30 };
  it('構造が未選択・その他なら緩和なし(700㎡)', () => {
    expect(ids(building(b))).toContain('EQ-002');
    expect(ids(building({ ...b, structure: 'other' }))).toContain('EQ-002');
  });
  it('耐火構造(又は準耐火・内装難燃)は2倍、耐火構造・内装難燃は3倍', () => {
    expect(ids(building({ ...b, structure: 'fireResistant' }))).not.toContain('EQ-002');
    expect(ids(building({ ...b, totalFloorArea: 1400, structure: 'fireResistant' }))).toContain('EQ-002');
    expect(ids(building({ ...b, totalFloorArea: 2099, structure: 'fireResistantFinish' }))).not.toContain('EQ-002');
    expect(ids(building({ ...b, totalFloorArea: 2100, structure: 'fireResistantFinish' }))).toContain('EQ-002');
  });
  it('設置済みなら構造によらず抽出(維持管理の確認)', () => {
    expect(ids(building({ ...b, structure: 'fireResistantFinish', installedEquipment: ['indoorHydrant'] }))).toContain('EQ-002');
  });
});

describe('変電設備・発電設備(別々に選ぶ)', () => {
  const ids = (b: BuildingInfo) => extractChecklistItems(b).map((i) => i.id);
  it('発電設備だけでも変電設備・発電設備の項目と設置届出を抽出する', () => {
    expect(ids(makeBuilding({ facilities: ['generator'] }))).toEqual(expect.arrayContaining(['FU-005', 'NT-002']));
    expect(ids(makeBuilding({ facilities: ['substation'] }))).toEqual(expect.arrayContaining(['FU-005', 'NT-002']));
    expect(ids(makeBuilding({ facilities: [] }))).not.toContain('FU-005');
  });
});

describe('階ごとの判定(階ごとの収容人員・床面積で抽出)', () => {
  const ids = (b: BuildingInfo) => extractChecklistItems(b).map((i) => i.id);
  const cap = (floors: number, each: number) =>
    Object.fromEntries(Array.from({ length: floors }, (_, i) => [String(i + 1), each]));

  it('避難器具:建物全体ではなく階ごとの収容人員で判定する', () => {
    // 15項 5階建て、各階100人(合計500人)→ どの階も150人未満なので抽出しない
    const b = makeBuilding({ usage: '15', floorsAbove: 5, capacity: 500, floorCapacities: cap(5, 100) });
    expect(ids(b)).not.toContain('EQ-007');
    // 3階が160人 → 抽出
    expect(ids({ ...b, floorCapacities: { ...cap(5, 100), '3': 160 }, capacity: 560 })).toContain('EQ-007');
  });

  it('避難器具:避難階(1階)の収容人員は数えない', () => {
    const b = makeBuilding({ usage: '3ロ', floorsAbove: 3, capacity: 240, floorCapacities: { '1': 200, '2': 20, '3': 20 } });
    expect(ids(b)).not.toContain('EQ-007');
    expect(ids({ ...b, floorCapacities: { '1': 200, '2': 60, '3': 20 } })).toContain('EQ-007');
  });

  it('避難器具:階ごとの収容人員が未入力の案件は棟全体の収容人員で判定する', () => {
    const b = makeBuilding({ usage: '3ロ', floorsAbove: 3, capacity: 60 });
    expect(ids(b)).toContain('EQ-007');
  });

  it('自動火災報知設備:延べ面積が基準未満でも、3階以上の階の床面積が300㎡以上なら抽出', () => {
    const b = makeBuilding({ usage: '15', floorsAbove: 3, totalFloorArea: 900, floorAreas: { '1': 300, '2': 300, '3': 300 } });
    expect(ids(b)).toContain('EQ-004');
    expect(ids({ ...b, totalFloorArea: 870, floorAreas: { '1': 300, '2': 300, '3': 270 } })).not.toContain('EQ-004');
  });

  it('非常警報設備:地階の収容人員が20人以上なら抽出', () => {
    const b = makeBuilding({ usage: '15', floorsAbove: 2, floorsBelow: 1, capacity: 45, floorCapacities: { B1: 25, '1': 10, '2': 10 } });
    expect(ids(b)).toContain('EQ-006');
    expect(ids({ ...b, floorCapacities: { B1: 15, '1': 15, '2': 15 } })).not.toContain('EQ-006');
  });
});
