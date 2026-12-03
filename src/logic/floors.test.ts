import { describe, expect, it } from 'vitest';
import { addToValue, clearFloorCounts, floorKeys, floorLabel, incrementCountKey, incrementCountsKey, sumPerFloor } from './floors';

describe('floors', () => {
  it('lists basement (deepest first) then above-ground floors', () => {
    expect(floorKeys({ floorsAbove: 3, floorsBelow: 2 })).toEqual(['B2', 'B1', '1', '2', '3']);
    expect(floorKeys({ floorsAbove: 1, floorsBelow: 0 })).toEqual(['1']);
  });

  it('formats labels', () => {
    expect(floorLabel('B1')).toBe('地下1階');
    expect(floorLabel('12')).toBe('12階');
  });

  it('sums only current floors and counts invalid input', () => {
    const v = { B1: '2', '1': '３', '2': '1.5', '3': 'abc', '9': '100' };
    expect(sumPerFloor(v, ['B1', '1', '2', '3'])).toEqual({ total: 6.5, filled: 3, invalid: 1 });
    expect(sumPerFloor(undefined, ['1'])).toEqual({ total: 0, filled: 0, invalid: 0 });
    expect(sumPerFloor({ '1': '0.1', '2': '0.2' }, ['1', '2']).total).toBe(0.3);
  });
});

describe('addToValue(消火器の型ボタン)', () => {
  it('空欄は0から足し、入力済みの値に足す', () => {
    expect(addToValue(undefined, 3)).toBe('3');
    expect(addToValue('', 2)).toBe('2');
    expect(addToValue('12', 3)).toBe('15');
    expect(addToValue('１２', 1)).toBe('13');
    expect(addToValue('1.5', 2)).toBe('3.5');
  });
});

describe('加算ボタンの押した回数', () => {
  it('階ごと・ボタンごとに保存し、その階だけ消せる', () => {
    expect(incrementCountsKey('abilityUnits')).toBe('abilityUnits:counts');
    const counts = { [incrementCountKey('1', '10型')]: '2', [incrementCountKey('1', '4型')]: '1', [incrementCountKey('2', '6型')]: '1' };
    expect(clearFloorCounts(counts, '1')).toEqual({ '2|6型': '1' });
  });
});
