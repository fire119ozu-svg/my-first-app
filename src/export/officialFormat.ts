/**
 * 査察結果通知書等(高知市査察事務処理マニュアルの様式)用の書式。
 */
import type { LegalBasis } from '../types/inspection';

/**
 * 和暦(令和以降。それ以前は平成)。
 * 例:2026-11-27 → 令和8年11月27日
 */
export function toWareki(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const reiwa = y > 2019 || (y === 2019 && mo >= 5);
  const era = reiwa ? '令和' : '平成';
  const n = reiwa ? y - 2018 : y - 1988;
  return `${era}${n === 1 ? '元' : n}年${mo}月${d}日`;
}

const SHORT_LAW: Record<LegalBasis['law'], string> = {
  消防法: '法',
  消防法施行令: '令',
  消防法施行規則: '規則',
  高知市火災予防条例: '火災予防条例',
};

/**
 * 根拠法令を様式第5号の書き方にする。
 * 例:[消防法 第8条の3, 消防法施行令 第4条の3] → 「法第8条の3、令第4条の3」
 *     「第6条〜第9条」→「第6条から第9条」
 */
export function formatCitation(list: LegalBasis[]): string {
  return list.map((l) => `${SHORT_LAW[l.law]}${l.article.replace(/〜/g, 'から')}`).join('、');
}

/** 所属から消防署名を取り出す(例:高知市中央消防署庶務予防係 → 高知市中央消防署) */
export function stationOf(department: string): string {
  const m = department.match(/^(.*?消防署)/);
  return m ? m[1] : '';
}

/**
 * 公用文の数字の書き方にそろえる:1桁の数字は全角、2桁以上は半角。
 * 例:令和8年11月30日 → 令和８年11月30日、第4条 → 第４条、088-856-9902 はそのまま。
 * 位取りのカンマ・小数点を含む数(1,000・1.5)は半角の1つの数として扱う。
 */
export function toOfficialDigits(text: string): string {
  return text.replace(/[0-9０-９]+(?:[,，][0-9０-９]{3})*(?:[.．][0-9０-９]+)?/g, (m) => {
    const half = m.replace(/[０-９，．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
    return /^\d$/.test(half) ? String.fromCharCode(half.charCodeAt(0) + 0xfee0) : half;
  });
}

/** 市外局番が4桁の地域(高知県内:中村・宿毛・土佐清水・須崎・佐川・安芸・室戸・香美など) */
const AREA_CODE_4 = ['0880', '0887', '0889'];
/** 市外局番が2桁の地域 */
const AREA_CODE_2 = ['03', '06'];

/**
 * 電話番号にハイフンを入れる(利用者の指示:2026年12月3日)。
 * 既にハイフン等の区切りがあれば、全角数字を半角にするだけでそのまま使う。
 * 固定電話(10桁)は市外局番で区切る(高知市 088-XXX-XXXX、0880/0887/0889 は 4-2-4、03/06 は 2-4-4)。
 * 携帯・IP電話(070/080/090/050、11桁)は 3-4-4、0120・0800 は 4-3-3。分からない形はそのまま返す
 */
export function formatPhone(raw: string): string {
  const s = raw.trim().replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (/[-‐－ー―\s()（）]/.test(s)) return s.replace(/[‐－ー―]/g, '-');
  if (!/^0\d+$/.test(s)) return s;
  if (s.length === 11 && /^0[5789]0/.test(s)) return `${s.slice(0, 3)}-${s.slice(3, 7)}-${s.slice(7)}`;
  if (s.length === 10 && /^0(120|800)/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 7)}-${s.slice(7)}`;
  if (s.length === 10) {
    if (AREA_CODE_2.some((a) => s.startsWith(a))) return `${s.slice(0, 2)}-${s.slice(2, 6)}-${s.slice(6)}`;
    if (AREA_CODE_4.some((a) => s.startsWith(a))) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
    return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}`;
  }
  return s;
}

/**
 * 氏名の姓と名の間は全角1字あける(利用者の指示:2026年12月15日)。
 * 入力では姓と名をスペース(半角・全角どちらでも)で区切ってもらい、区切りを全角1字にそろえる。区切りが無ければそのまま
 */
export function spacedName(name: string | undefined): string {
  return (name ?? '').trim().replace(/[\s\u3000]+/g, '　');
}
