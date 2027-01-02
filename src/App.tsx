import { useEffect } from 'react';
import { useRoute } from './router';
import { CaseFormScreen } from './screens/CaseFormScreen';
import { CaseListScreen } from './screens/CaseListScreen';
import { CheckScreen } from './screens/CheckScreen';
import { FieldScreen } from './screens/FieldScreen';
import { requestPersistentStorage } from './storage/caseStore';

export default function App() {
  const route = useRoute();

  useEffect(() => {
    // 保存データがブラウザに自動削除されないよう要求(対応ブラウザのみ)
    void requestPersistentStorage();
  }, []);

  return (
    <div className="app">
      {route.name === 'list' && <CaseListScreen />}
      {route.name === 'new' && <CaseFormScreen key="new" />}
      {route.name === 'edit' && <CaseFormScreen key={`edit-${route.caseId}`} caseId={route.caseId} />}
      {route.name === 'check' && <FieldScreen key={route.caseId} caseId={route.caseId} />}
      {route.name === 'pre' && <CheckScreen key={`pre-${route.caseId}`} caseId={route.caseId} mode="pre" />}
      {route.name === 'judge' && <CheckScreen key={`judge-${route.caseId}`} caseId={route.caseId} mode="judge" />}
    </div>
  );
}
