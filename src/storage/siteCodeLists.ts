/**
 * 署所・地区の番号と名前の一覧(台帳表の敷地番号の選択肢)。
 * 内部の情報なのでリポジトリに入れず、利用者が CSV を取り込んで端末(localStorage)に保存する(2027年1月2日、利用者の指示)。
 * CSV の形式:見出し行「種類,番号,名前」、行は「署所,番号,名前」「地区,番号,名前」。Shift_JIS・UTF-8 のどちらでも読む
 */
import { readSetting, storageKey } from '../channel';

export interface CodeEntry {
  code: string;
  name: string;
}

export interface SiteCodeLists {
  offices: CodeEntry[];
  districts: CodeEntry[];
}

const KEY = 'siteCodeLists:v1';
const EMPTY: SiteCodeLists = { offices: [], districts: [] };

export function loadSiteCodeLists(): SiteCodeLists {
  try {
    const raw = readSetting(KEY);
    if (!raw) return EMPTY;
    const v = JSON.parse(raw) as Partial<SiteCodeLists>;
    return { offices: v.offices ?? [], districts: v.districts ?? [] };
  } catch {
    return EMPTY;
  }
}

export function storeSiteCodeLists(lists: SiteCodeLists) {
  localStorage.setItem(storageKey(KEY), JSON.stringify(lists));
}

/** バイト列を文字列に(UTF-8 として正しくなければ Shift_JIS) */
export function decodeCsv(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

/** CSV の1行を欄に分ける(「"」で囲んだ欄にも対応) */
function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** 全角の数字を半角に */
const halfDigits = (s: string) => s.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));

/**
 * CSV を読む。種類が「署所」「地区」以外の行・番号の無い行は飛ばす(見出し行も)。
 * 番号は数字のみなら2桁にそろえる(「1」→「01」)。同じ番号は後の行で置き換える
 */
export function parseSiteCodeCsv(text: string): SiteCodeLists {
  const offices = new Map<string, string>();
  const districts = new Map<string, string>();
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (!line.trim()) continue;
    const [kind = '', rawCode = '', name = ''] = splitLine(line);
    const code = halfDigits(rawCode);
    if (!code) continue;
    const padded = /^\d$/.test(code) ? `0${code}` : code;
    if (kind === '署所') offices.set(padded, name);
    else if (kind === '地区') districts.set(padded, name);
  }
  const list = (m: Map<string, string>) => [...m].map(([code, name]) => ({ code, name }));
  return { offices: list(offices), districts: list(districts) };
}
