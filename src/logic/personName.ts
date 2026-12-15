/**
 * 氏名の姓と名(入力欄は姓・名に分け、保存は「姓　名」の1つの文字列。利用者の指示:2026年12月15日)。
 * 様式(通知書・改善計画・結果報告書)に姓と名の間を全角1字あけて書くため。
 * 以前に1つの欄で入力した氏名は、最初の空白(半角・全角)で姓と名に分ける。空白が無ければ全部を姓とする
 */
export function splitName(name: string): { family: string; given: string } {
  const m = /^(.*?)[\s　]+(.*)$/.exec(name);
  return m ? { family: m[1], given: m[2] } : { family: name, given: '' };
}

/** 姓と名を全角空白でつなぐ。名だけのときも先頭に空白を残し、開き直したときに名の欄に戻るようにする */
export function joinName(family: string, given: string): string {
  const f = family.trim();
  const g = given.trim();
  return g ? `${f}　${g}` : f;
}
