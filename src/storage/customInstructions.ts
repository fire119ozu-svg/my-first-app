/**
 * 自分で追加した指導文(項目ごと)。次の案件でも選べるように端末(localStorage)に覚えておく。
 * 案件で使った文は案件の結果(CheckEntry.instructions)にも保存されるため、この一覧が消えても案件の内容は失われない。
 */
import { readSetting, storageKey } from '../channel';

const KEY = 'customInstructions:v1';

type Store = Record<string, string[]>;

function load(): Store {
  try {
    const raw = readSetting(KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, list]) => [
        k,
        Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [],
      ]),
    );
  } catch {
    // 保存領域が使えない環境では空
    return {};
  }
}

function save(s: Store) {
  try {
    localStorage.setItem(storageKey(KEY), JSON.stringify(s));
  } catch {
    // 保存できなくても、案件には選んだ文が保存される
  }
}

/** その項目に自分で追加した文(追加した順) */
export function loadCustomInstructions(itemId: string): string[] {
  return load()[itemId] ?? [];
}

/** 文を追加する(同じ文は重複させない)。追加後の一覧を返す */
export function addCustomInstruction(itemId: string, text: string): string[] {
  const t = text.trim();
  const s = load();
  const list = s[itemId] ?? [];
  if (t && !list.includes(t)) s[itemId] = [...list, t];
  save(s);
  return s[itemId] ?? [];
}

/** 文を一覧から外す(案件で選んだ文には影響しない)。外した後の一覧を返す */
export function removeCustomInstruction(itemId: string, text: string): string[] {
  const s = load();
  s[itemId] = (s[itemId] ?? []).filter((x) => x !== text);
  if (s[itemId].length === 0) delete s[itemId];
  save(s);
  return s[itemId] ?? [];
}
