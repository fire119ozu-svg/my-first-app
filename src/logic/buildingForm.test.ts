import { describe, expect, it } from 'vitest';
import { emptyOpening, emptyOpeningRecord } from './openings';
import {
  emptyBuildingForm,
  emptyRenovation,
  emptySiteForm,
  emptyTenant,
  parseNumber,
  summarizeCapacity,
  toBuildingForm,
  validateBuildingForm,
  validateSiteForm,
  capacityMissing,
  toSiteForm,
  type TenantForm, summarizeFloorArea } from './buildingForm';

describe('parseNumber', () => {
  it('accepts full-width digits and commas', () => {
    expect(parseNumber('１，２００.５')).toBe(1200.5);
    expect(parseNumber('3,000')).toBe(3000);
  });
  it('rejects empty and invalid input', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('-1')).toBeNull();
  });
});

describe('validateSiteForm', () => {
  it('requires a name and trims people', () => {
    expect(validateSiteForm(emptySiteForm()).errors.name).toBeDefined();
    const { site } = validateSiteForm({
      ...emptySiteForm(),
      name: ' ○○ビル ',
      representative: { title: ' 代表取締役 ', name: ' 高知太郎 ' },
      witness: { title: ' ', name: '' },
    });
    expect(site).toEqual({ name: '○○ビル', address: '', representative: { title: '代表取締役', name: '高知太郎' }, witness: undefined });
  });

  it('敷地面積は任意(全角も可)、数値でなければエラー', () => {
    const base = { ...emptySiteForm(), name: '○○ビル' };
    expect(validateSiteForm({ ...base, siteArea: '１２００．５' }).site?.siteArea).toBe(1200.5);
    expect(validateSiteForm(base).site).not.toHaveProperty('siteArea');
    expect(validateSiteForm({ ...base, siteArea: 'abc' }).errors.siteArea).toBeDefined();
    expect(toSiteForm({ name: 'a', address: '', siteArea: 800 }).siteArea).toBe('800');
    expect(toSiteForm({ name: 'a', address: '' }).siteArea).toBe('');
  });

  it('相手方の電話番号・緊急連絡先は任意(空欄は保存しない)', () => {
    const base = { ...emptySiteForm(), name: '○○ビル' };
    const site = validateSiteForm({ ...base, phone: ' 0888569902 ', emergencyPhone: '' }).site!;
    expect(site.phone).toBe('0888569902');
    expect(site).not.toHaveProperty('emergencyPhone');
    expect(validateSiteForm({ ...base, emergencyName: ' 尾張次郎 ' }).site?.emergencyName).toBe('尾張次郎');
    expect(toSiteForm({ name: 'a', address: '', emergencyPhone: '09012345678' })).toMatchObject({ phone: '', emergencyPhone: '09012345678' });
  });
});

describe('validateBuildingForm', () => {
  const valid = {
    ...emptyBuildingForm('b1'),
    label: ' A棟 ',
    usage: '15' as const,
    totalFloorArea: '800',
    floorsAbove: '3',
    floorsBelow: '1',
    floorCapacities: { B1: '5', '1': '20', '2': '20', '3': '15' },
  };

  it('converts a valid form and totals capacity per floor', () => {
    const { building, errors } = validateBuildingForm(valid);
    expect(errors).toEqual({});
    expect(building).toMatchObject({
      id: 'b1',
      label: 'A棟',
      totalFloorArea: 800,
      floorsAbove: 3,
      floorsBelow: 1,
      capacity: 60,
      floorCapacities: { B1: 5, '1': 20, '2': 20, '3': 15 },
      tenants: [],
      subUsages: [],
    });
    expect(building).not.toHaveProperty('capacityFallback');
  });

  it('ignores capacities of floors that no longer exist', () => {
    const { building } = validateBuildingForm({ ...valid, floorsAbove: '2', floorsBelow: '0' });
    expect(building?.capacity).toBe(40);
    expect(building?.floorCapacities).toEqual({ '1': 20, '2': 20 });
  });

  it('最高高さは任意(未入力はエラーにしない。全角も可、数値でなければエラー)', () => {
    expect(validateBuildingForm(valid).errors.height).toBeUndefined();
    expect(validateBuildingForm(valid).building).not.toHaveProperty('height');
    const b = validateBuildingForm({ ...valid, height: '３２．５' }).building!;
    expect(b.height).toBe(32.5);
    expect(toBuildingForm(b).height).toBe('32.5');
    expect(validateBuildingForm({ ...valid, height: 'abc' }).errors.height).toBeDefined();
  });

  it('各階の用途は入力のある階だけ保存し、開き直すと戻る', () => {
    const { building } = validateBuildingForm({ ...valid, floorUses: { '1': ' 事務所 ', '2': '', '9': '倉庫' } });
    expect(building?.floorUses).toEqual({ '1': '事務所' }); // 空欄と、階の一覧に無い階は保存しない
    expect(toBuildingForm(building!).floorUses).toEqual({ '1': '事務所' });
    expect(validateBuildingForm({ ...valid, floorUses: {} }).building).not.toHaveProperty('floorUses');
  });

  it('収容人員は任意(未入力は0人として保存し、画面で警告する)', () => {
    expect(validateBuildingForm({ ...valid, floorCapacities: { '1': '10' } }).building?.capacity).toBe(10);
    const blank = validateBuildingForm({ ...valid, floorCapacities: {} });
    expect(blank.errors.capacity).toBeUndefined();
    expect(blank.building).toMatchObject({ capacity: 0, floorCapacities: {} });
    expect(capacityMissing(blank.building!)).toBe(true);
    expect(capacityMissing({ capacity: 10 })).toBe(false);
    // 0人と入力した場合は入力済み(警告しない)
    const zero = validateBuildingForm({ ...valid, floorCapacities: { '1': '0' } }).building!;
    expect(zero).toMatchObject({ capacity: 0, floorCapacities: { '1': 0 } });
    expect(capacityMissing(zero)).toBe(false);
    expect(capacityMissing({ capacity: 0, floorCapacities: {}, tenants: [{ id: 't', name: '', usage: '15', floor: '', capacity: 0 }] })).toBe(false);
    // 未入力で保存した棟を開き直しても「以前は合計のみ」の案内は出さない
    expect(toBuildingForm(blank.building!).capacityFallback).toBeNull();
  });

  it('uses the migrated total until floors are entered', () => {
    const migrated = { ...valid, floorCapacities: {}, capacityFallback: 342 };
    expect(validateBuildingForm(migrated).building).toMatchObject({ capacity: 342, floorCapacities: {} });
    expect(validateBuildingForm({ ...migrated, floorCapacities: { '1': '10' } }).building?.capacity).toBe(10);
  });

  it('reports required fields', () => {
    const { building, errors } = validateBuildingForm(emptyBuildingForm());
    expect(building).toBeNull();
    expect(Object.keys(errors).sort()).toEqual(['floorsAbove', 'totalFloorArea', 'usage']);
  });

  it('rejects zero floors above ground and fractional counts', () => {
    expect(validateBuildingForm({ ...valid, floorsAbove: '0' }).errors.floorsAbove).toBeDefined();
    expect(validateBuildingForm({ ...valid, floorCapacities: { '1': '1.5' } }).errors['floor:1']).toBeDefined();
  });

  describe('16項 tenants', () => {
    const t = (o: Partial<TenantForm>): TenantForm => ({ ...emptyTenant(), ...o });
    const composite = {
      ...valid,
      usage: '16イ' as const,
      floorCapacities: { '1': '999' }, // 16項では使わない
      tenants: [
        t({ id: 't1', name: '○○食堂', usage: '3ロ', floor: '1', area: '120', capacity: '40' }),
        t({ id: 't2', name: '△△商事', usage: '15', floor: '2', area: '200', capacity: '30' }),
        t({ id: 't3', name: '△△商事', usage: '15', floor: '3', capacity: '25' }),
        t({ id: 't4', name: '共用部', usage: '15', capacity: '5' }),
        t({ id: 't5' }), // 空行は無視
      ],
    };

    it('derives sub-usages and per-floor capacity from tenants', () => {
      const { building, errors } = validateBuildingForm(composite);
      expect(errors).toEqual({});
      expect(building?.subUsages).toEqual(['3ロ', '15']);
      expect(building?.floorCapacities).toEqual({ '1': 40, '2': 30, '3': 25 });
      expect(building?.capacity).toBe(100); // 階未設定の共用部も合計に含む
      expect(building?.tenants).toHaveLength(4);
      expect(building?.tenants[0]).toEqual({ id: 't1', name: '○○食堂', usage: '3ロ', floor: '1', area: 120, capacity: 40 });
      expect(building?.tenants[2]).not.toHaveProperty('area');
    });

    it('summarizes capacity for the form', () => {
      expect(summarizeCapacity(composite)).toEqual({ byFloor: { '1': 40, '2': 30, '3': 25 }, partsByFloor: {}, total: 100, unassigned: 5 });
    });

    it('requires tenant usage and numeric values', () => {
      const { errors } = validateBuildingForm({
        ...composite,
        tenants: [t({ id: 'x', name: '名称のみ', area: 'abc', capacity: '1.5', floor: '9' })],
      });
      expect(errors['tenant:x:usage']).toBeDefined();
      expect(errors['tenant:x:area']).toBeDefined();
      expect(errors['tenant:x:capacity']).toBeDefined();
      expect(errors['tenant:x:floor']).toBeDefined();
      expect(errors.tenants).toBeDefined();
    });

    it('drops tenants when the usage is not 16項', () => {
      const { building } = validateBuildingForm({ ...composite, usage: '15' });
      expect(building?.tenants).toEqual([]);
      expect(building?.subUsages).toEqual([]);
      expect(building?.capacity).toBe(999);
    });

    it('round-trips through the edit form', () => {
      const { building } = validateBuildingForm(composite);
      const form = toBuildingForm(building!);
      expect(form.tenants[0]).toMatchObject({ name: '○○食堂', area: '120', capacity: '40' });
      expect(form.capacityFallback).toBeNull();
      expect(validateBuildingForm(form).building).toEqual(building);
    });
  });

  describe('renovation', () => {
    it('is undefined when nothing is entered', () => {
      expect(validateBuildingForm(valid).building?.renovation).toBeUndefined();
    });

    it('keeps details when 有 and converts the area', () => {
      const { building } = validateBuildingForm({
        ...valid,
        renovation: { ...emptyRenovation(), status: 'yes', location: ' 3階 東側 ', area: '１２０.５', period: '令和5年3月', photoIds: ['p1'], photoCaptions: { p1: '東側外観', gone: 'x' } },
      });
      expect(building?.renovation).toEqual({
        status: 'yes', location: '3階 東側', area: 120.5, period: '令和5年3月', photoIds: ['p1'], photoCaptions: { p1: '東側外観' },
      });
    });

    it('drops details when 無 but keeps photos', () => {
      const { building } = validateBuildingForm({
        ...valid,
        renovation: { ...emptyRenovation(), status: 'no', location: '3階', area: '10', period: 'R5', photoIds: ['p1'] },
      });
      expect(building?.renovation).toEqual({ status: 'no', location: '', period: '', photoIds: ['p1'], photoCaptions: {} });
    });

    it('keeps photos even when 有無 is not selected', () => {
      const { building } = validateBuildingForm({ ...valid, renovation: { ...emptyRenovation(), photoIds: ['p1'] } });
      expect(building?.renovation?.status).toBeNull();
      expect(building?.renovation?.photoIds).toEqual(['p1']);
    });

    it('rejects a non-numeric area and allows an empty one', () => {
      expect(validateBuildingForm({ ...valid, renovation: { ...emptyRenovation(), status: 'yes', area: 'abc' } }).errors.renovationArea).toBeDefined();
      expect(validateBuildingForm({ ...valid, renovation: { ...emptyRenovation(), status: 'yes', area: '' } }).building?.renovation).not.toHaveProperty('area');
    });

    it('round-trips through the edit form', () => {
      const { building } = validateBuildingForm({ ...valid, renovation: { ...emptyRenovation(), status: 'yes', area: '120' } });
      expect(toBuildingForm(building!).renovation.area).toBe('120');
    });
  });
  describe('有効開口部', () => {
    it('validates opening records and round-trips through the edit form', () => {
      const rec = { ...emptyOpeningRecord('2'), floorArea: '120', openings: [{ ...emptyOpening('full'), width: '80', height: '130', count: '2' }] };
      const { building, errors } = validateBuildingForm({ ...valid, openingRecords: [rec] });
      expect(errors).toEqual({});
      expect(building?.openingRecords).toEqual([
        {
          id: rec.id,
          floor: '2',
          floorArea: 120,
          memo: '',
          photoIds: [],
          photoCaptions: {},
          openings: [
            { id: rec.openings[0].id, direction: '', location: '', kind: 'full', width: 80, height: 130, count: 2, photoIds: [], photoCaptions: {} },
          ],
        },
      ]);
      const back = toBuildingForm(building!).openingRecords;
      expect(back[0]).toMatchObject({ floor: '2', floorArea: '120', openings: [{ width: '80', height: '130', count: '2' }] });
    });

    it('does not allow basement floors', () => {
      const rec = { ...emptyOpeningRecord('B1'), memo: 'x' };
      expect(validateBuildingForm({ ...valid, openingRecords: [rec] }).errors).toEqual({
        [`openingRecord:${rec.id}:floor`]: '階を選び直してください',
      });
    });
  });

  describe('各階の床面積', () => {
    it('入力すると延べ面積は各階の合計(地階を含む。範囲外の階は除く)', () => {
      const { building, errors } = validateBuildingForm({
        ...valid,
        totalFloorArea: '',
        floorAreas: { B1: '200.5', '1': '３００', '2': '250', '3': '', '4': '999' },
      });
      expect(errors).toEqual({});
      expect(building?.totalFloorArea).toBe(750.5);
      expect(building?.floorAreas).toEqual({ B1: 200.5, '1': 300, '2': 250 });
      expect(toBuildingForm(building!).floorAreas).toEqual({ B1: '200.5', '1': '300', '2': '250' });
    });

    it('未入力なら延べ面積を直接入力する', () => {
      const { building } = validateBuildingForm({ ...valid, totalFloorArea: '800', floorAreas: {} });
      expect(building).toMatchObject({ totalFloorArea: 800, floorAreas: {} });
      expect(summarizeFloorArea({ ...valid, floorAreas: {} }).total).toBeNull();
    });

    it('数値として読めない床面積はエラー', () => {
      expect(validateBuildingForm({ ...valid, floorAreas: { '2': 'abc' } }).errors).toEqual({
        'floorArea:2': '2階の床面積を数値で入力してください',
      });
    });
  });
});

describe('収容人員の内訳(従業者等・その他(㎡割))', () => {
  const base = {
    ...emptyBuildingForm('b1'),
    usage: '15' as const,
    totalFloorArea: '800',
    floorsAbove: '2',
    floorsBelow: '0',
  };

  it('階ごとに従業者等とその他を入力すると、その和を収容人員とし内訳を保存する', () => {
    const { building, errors } = validateBuildingForm({
      ...base,
      floorStaff: { '1': '10', '2': '５' },
      floorOther: { '1': '30' },
    });
    expect(errors).toEqual({});
    expect(building).toMatchObject({
      capacity: 45,
      floorCapacities: { '1': 40, '2': 5 },
      floorCapacityParts: { '1': { staff: 10, other: 30 }, '2': { staff: 5 } },
    });
  });

  it('内訳の無い以前のデータは合計のまま使い、内訳を入力した階は置き換わる', () => {
    const { building } = validateBuildingForm({ ...base, floorCapacities: { '1': '50', '2': '20' }, floorStaff: { '2': '8' } });
    expect(building).toMatchObject({ capacity: 58, floorCapacities: { '1': 50, '2': 8 }, floorCapacityParts: { '2': { staff: 8 } } });
  });

  it('整数でない内訳はエラー', () => {
    expect(validateBuildingForm({ ...base, floorStaff: { '1': '1.5' } }).errors['floor:1']).toBeDefined();
  });

  it('保存した内訳を編集画面に戻す(内訳のある階は合計を入れない)', () => {
    const { building } = validateBuildingForm({ ...base, floorCapacities: { '1': '50' }, floorStaff: { '2': '8' }, floorOther: { '2': '2' } });
    const form = toBuildingForm(building!);
    expect(form.floorCapacities).toEqual({ '1': '50' });
    expect(form.floorStaff).toEqual({ '2': '8' });
    expect(form.floorOther).toEqual({ '2': '2' });
  });

  it('16項:テナントの内訳を階ごとに合計する(内訳の無いテナントがいる階は内訳を出さない)', () => {
    const t = (o: Partial<TenantForm>): TenantForm => ({ ...emptyTenant(), usage: '3ロ', ...o });
    const { building, errors } = validateBuildingForm({
      ...base,
      usage: '16イ',
      tenants: [
        t({ id: 'a', floor: '1', staff: '5', other: '40' }),
        t({ id: 'b', floor: '1', staff: '3' }),
        t({ id: 'c', floor: '2', capacity: '20' }), // 以前のデータ(合計のみ)
        t({ id: 'd', floor: '2', staff: '2', other: '6' }),
      ],
    });
    expect(errors).toEqual({});
    expect(building!.tenants.find((x) => x.id === 'a')).toMatchObject({ capacity: 45, staff: 5, other: 40 });
    expect(building!.capacity).toBe(76);
    expect(building!.floorCapacities).toEqual({ '1': 48, '2': 28 });
    expect(building!.floorCapacityParts).toEqual({ '1': { staff: 8, other: 40 } });
    const back = toBuildingForm(building!).tenants;
    expect(back.find((x) => x.id === 'a')).toMatchObject({ staff: '5', other: '40', capacity: '' });
    expect(back.find((x) => x.id === 'c')).toMatchObject({ staff: '', other: '', capacity: '20' });
  });
});
