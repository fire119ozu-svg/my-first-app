import { useRef, useState } from 'react';
import { decodeCsv, loadSiteCodeLists, parseSiteCodeCsv, storeSiteCodeLists } from '../storage/siteCodeLists';

/**
 * 署所・地区の一覧(CSV)を端末に取り込む(案件一覧の画面。試験版:2027年1月2日、利用者の指示)。
 * 取り込み直すと一覧を置き換える
 */
export function SiteCodeImport() {
  const input = useRef<HTMLInputElement>(null);
  const [lists, setLists] = useState(loadSiteCodeLists);
  const [message, setMessage] = useState<string | null>(null);

  const load = async (file: File) => {
    try {
      const parsed = parseSiteCodeCsv(decodeCsv(await file.arrayBuffer()));
      if (!parsed.offices.length && !parsed.districts.length) {
        setMessage('取り込めませんでした。1列目が「署所」か「地区」、2列目が番号、3列目が名前の CSV を選んでください。');
        return;
      }
      storeSiteCodeLists(parsed);
      setLists(parsed);
      setMessage(`取り込みました(署所 ${parsed.offices.length}件・地区 ${parsed.districts.length}件)。`);
    } catch (e) {
      setMessage(`取り込めませんでした(${String(e)})`);
    }
  };

  return (
    <section className="section site-codes">
      <h2 className="section-title">署所・地区の一覧(台帳表の敷地番号)</h2>
      <p className="muted small">
        {lists.offices.length + lists.districts.length
          ? `取り込み済み:署所 ${lists.offices.length}件・地区 ${lists.districts.length}件`
          : 'まだ取り込んでいません(取り込むまでは番号を手で入力します)'}
      </p>
      <button type="button" className="secondary-btn" onClick={() => input.current?.click()}>
        署所・地区の一覧を取り込む(CSV)
      </button>
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void load(f);
        }}
      />
      {message && (
        <p className="small" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
