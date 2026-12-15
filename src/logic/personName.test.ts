import { describe, expect, it } from 'vitest';
import { joinName, splitName } from './personName';

describe('氏名の姓と名', () => {
  it('姓と名を全角空白でつなぎ、分け直せる', () => {
    expect(joinName('高知', '太郎')).toBe('高知　太郎');
    expect(splitName('高知　太郎')).toEqual({ family: '高知', given: '太郎' });
    // 名だけでも開き直したときに名の欄に戻る
    expect(joinName('', '太郎')).toBe('　太郎');
    expect(splitName('　太郎')).toEqual({ family: '', given: '太郎' });
    expect(joinName('高知', '')).toBe('高知');
    expect(joinName(' 高知 ', ' 太郎 ')).toBe('高知　太郎');
  });

  it('以前に1つの欄で入力した氏名は最初の空白で分ける(空白が無ければ全部を姓に)', () => {
    expect(splitName('高知 太郎')).toEqual({ family: '高知', given: '太郎' });
    expect(splitName('高知太郎')).toEqual({ family: '高知太郎', given: '' });
    expect(splitName('')).toEqual({ family: '', given: '' });
  });
});
