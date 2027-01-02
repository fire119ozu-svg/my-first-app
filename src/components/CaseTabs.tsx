import { paths } from '../router';

export type CaseTab = 'edit' | 'pre' | 'check' | 'judge';

const TABS: [CaseTab, string][] = [
  ['edit', '対象物情報'],
  ['pre', '事前チェック'],
  ['check', '現場チェック'],
  ['judge', '適否判定'],
];

/** 案件の画面の切り替え(対象物情報・事前チェック・現場チェック・適否判定。試験版:2027年1月2日、利用者の指示) */
export function CaseTabs({ caseId, active }: { caseId: string; active: CaseTab }) {
  return (
    <nav className="case-tabs" aria-label="画面">
      {TABS.map(([tab, label]) => (
        <a
          key={tab}
          href={paths[tab](caseId)}
          className={`case-tab${tab === active ? ' on' : ''}`}
          aria-current={tab === active ? 'page' : undefined}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
