/**
 * 試験版(/beta/ に公開する版。2027年1月2日、利用者の指示)の切り替え。
 * ビルド時の環境変数 APP_CHANNEL=beta で試験版になる。いまのアプリ(main)では何も変わらない。
 *
 * 試験版は、いまのアプリとは別の保存場所(IndexedDB の名前・localStorage のキー)を使い、
 * 最初に開いたときに、いまのアプリの案件・写真・参考資料を写し取る(いまのアプリのデータには書き込まない)。
 */
export const IS_BETA = __APP_CHANNEL__ === 'beta';

/** localStorage のキー(試験版は "beta:" を付けて、いまのアプリと分ける) */
export function storageKey(key: string): string {
  return IS_BETA ? `beta:${key}` : key;
}

/**
 * localStorage を読む。試験版でまだ値が無いときは、いまのアプリの値を読む(前回の所属・検査員など。
 * 書き込みは試験版のキーにだけ行う)
 */
export function readSetting(key: string): string | null {
  const v = localStorage.getItem(storageKey(key));
  return v === null && IS_BETA ? localStorage.getItem(key) : v;
}
