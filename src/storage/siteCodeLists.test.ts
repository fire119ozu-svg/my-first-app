import { describe, expect, it } from 'vitest';
import { usageCodeFor } from '../data/siteCodes';
import { padSiteNumber, validateSiteForm, emptySiteForm } from '../logic/buildingForm';
import { decodeCsv, parseSiteCodeCsv } from './siteCodeLists';

describe('署所・地区の一覧(CSV)', () => {
  it('見出し行を飛ばし、署所・地区を読む。地区の1桁は2桁に', () => {
    const lists = parseSiteCodeCsv('種類,番号,名前\r\n署所,99,見本署\r\n地区,1,見本町\r\n"地区","02","見本台"\r\nその他,9,x\r\n');
    expect(lists.offices).toEqual([{ code: '99', name: '見本署' }]);
    expect(lists.districts).toEqual([
      { code: '01', name: '見本町' },
      { code: '02', name: '見本台' },
    ]);
  });

  it('UTF-8(BOM付き)と Shift_JIS のどちらも読む', () => {
    const utf8 = new TextEncoder().encode('\uFEFF署所,99,見本署');
    expect(decodeCsv(utf8.buffer)).toBe('署所,99,見本署');
    // 「署所,99,見本署」の Shift_JIS
    const sjis = new Uint8Array([0x8f, 0x90, 0x8f, 0x8a, 0x2c, 0x39, 0x39, 0x2c, 0x8c, 0xa9, 0x96, 0x7b, 0x8f, 0x90]);
    expect(decodeCsv(sjis.buffer)).toBe('署所,99,見本署');
  });
});

describe('敷地番号', () => {
  it('項は1棟目の用途から選ぶ(6項ロ・ハと一覧に無い用途は空)', () => {
    expect(usageCodeFor('3ロ')).toBe('032');
    expect(usageCodeFor('4')).toBe('040');
    expect(usageCodeFor('6イ(2)')).toBe('061(2)');
    expect(usageCodeFor('6ニ')).toBe('064');
    expect(usageCodeFor('6ロ')).toBe('');
    expect(usageCodeFor('16イ')).toBe('161');
    expect(usageCodeFor('16の2')).toBe('');
    expect(usageCodeFor('')).toBe('');
  });

  it('番号は3桁(数字だけなら0で埋める)。項が未選択なら用途から選んだ番号で保存', () => {
    expect(padSiteNumber('12')).toBe('012');
    expect(padSiteNumber('１')).toBe('001');
    expect(padSiteNumber('1234')).toBe('1234');
    const form = { ...emptySiteForm(), name: 'x', siteNumber: { office: '99', usage: '', district: '01', number: '5' } };
    expect(validateSiteForm(form, '032').site?.siteNumber).toEqual({ office: '99', usage: '032', district: '01', number: '005' });
    expect(validateSiteForm({ ...emptySiteForm(), name: 'x' }).site?.siteNumber).toBeUndefined();
  });
});
