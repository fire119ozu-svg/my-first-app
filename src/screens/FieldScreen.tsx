/**
 * 現場チェック(階ごと)。試験版:2027年1月2日、利用者の指示。
 *
 * 検査は建物の階ごとに回るため、棟と階を選び、その階で見る項目に「不備」だけを入力する(適否は選ばない)。
 * - 消火器:その階の設置能力単位(10型・6型・4型のボタンで本数も数える)
 * - 有効開口部:その階の判定を表示し、入力・修正は対象物情報の有効開口部へ移る(記録は1か所にそろえる)
 * - 火を使用する設備等の設置届・少量危険物・指定可燃物の届出は「棟全体」で入力する
 * 適否は「適否判定」の画面で、ここで入力した不備を見ながら決める
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CaseTabs } from '../components/CaseTabs';
import { Header, HeaderLink } from '../components/Header';
import { PhotoStrip } from '../components/PhotoStrip';
import { OPENING_HINT_KEY } from '../components/OpeningRecordsInput';
import { ReferenceSheet } from '../components/ReferenceSheet';
import { CATEGORY_LABELS, getChecklistItem } from '../data/checklistItems';
import { groupByCategory } from '../logic/extractChecklist';
import { floorApplies, requiredOnFloor } from '../logic/floorRequirements';
import { floorKeys, floorLabel, incrementCountsKey } from '../logic/floors';
import {
  addEntryPhoto,
  addFloorDefect,
  buildingName,
  checklistOf,
  entryKey,
  newId,
  removeEntryPhoto,
  removeFloorDefect,
  setPhotoCaption,
  updateEntryField,
  updateFloorDefect,
} from '../logic/inspectionCase';
import { formatJudgement, judgeRecord } from '../logic/openings';
import { defectKinds, defectsOf, isPreCheck, isWholeBuilding } from '../logic/phases';
import { processImage } from '../photos/processImage';
import { paths, navigate } from '../router';
import { deletePhoto, getCase, saveCase, savePhoto } from '../storage/caseStore';
import type { BuildingInfo, CheckEntry, ChecklistItem, FloorDefect, FloorKey, InspectionCase, ItemFieldValue } from '../types/inspection';
import { ItemField } from './CheckScreen';

type SaveState = 'saved' | 'saving' | 'error';

/** 「棟全体」(届出など階によらない項目) */
const WHOLE = '';


const NO_IDS: string[] = [];
const NO_CAPTIONS: Record<string, string> = {};

export function FieldScreen({ caseId }: { caseId: string }) {
  const [data, setData] = useState<InspectionCase | null | undefined>(undefined);
  const [activeBuilding, setActiveBuilding] = useState(0);
  const [floor, setFloor] = useState<FloorKey | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [showingRefs, setShowingRefs] = useState(false);
  const [pendingPhotos, setPendingPhotos] = useState<Record<string, number>>({});
  const [photoError, setPhotoError] = useState<string | null>(null);
  const current = useRef<InspectionCase | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    void getCase(caseId).then((c) => {
      current.current = c ?? null;
      setData(c ?? null);
    });
  }, [caseId]);

  /** 変更を即時に端末へ保存する(順序を保つため直列化) */
  const commit = useCallback((update: (c: InspectionCase) => InspectionCase) => {
    if (!current.current) return;
    const next = update(current.current);
    current.current = next;
    setData(next);
    setSaveState('saving');
    saveChain.current = saveChain.current
      .then(() => saveCase(next))
      .then(
        () => {
          if (current.current === next) setSaveState('saved');
        },
        () => setSaveState('error'),
      );
  }, []);

  const bIndex = Math.min(activeBuilding, Math.max(0, (data?.buildings.length ?? 1) - 1));
  const building = data?.buildings[bIndex];
  const floorsAbove = building?.floorsAbove ?? 0;
  const floorsBelow = building?.floorsBelow ?? 0;
  const floors = useMemo(() => floorKeys({ floorsAbove, floorsBelow }), [floorsAbove, floorsBelow]);
  // 最初は1階(無ければ一番下の階)
  const f: FloorKey = floor ?? (floors.includes('1') ? '1' : (floors[0] ?? WHOLE));

  const itemIds = data && building ? checklistOf(data, building.id) : NO_IDS;
  const fieldItems = useMemo(
    () =>
      itemIds
        .map((id) => getChecklistItem(id))
        .filter((i): i is ChecklistItem => i !== undefined && !isPreCheck(i)),
    [itemIds],
  );

  const onAddPhotos = useCallback(
    async (key: string, files: File[], caption: string) => {
      const cid = current.current?.id;
      if (!cid) return;
      setPhotoError(null);
      const bump = (n: number) => setPendingPhotos((p) => ({ ...p, [key]: Math.max(0, (p[key] ?? 0) + n) }));
      bump(files.length);
      for (const file of files) {
        try {
          const img = await processImage(file);
          const id = newId();
          await savePhoto({ id, caseId: cid, itemId: key, ...img, createdAt: new Date().toISOString() });
          // 写真のコメントに階を入れておく(この階の写真として表示し、Excel の写真シートにも出る)
          commit((c) => setPhotoCaption(addEntryPhoto(c, key, id), key, id, caption));
        } catch (e) {
          setPhotoError(e instanceof Error ? `写真を追加できませんでした(${e.message})` : '写真を追加できませんでした');
        } finally {
          bump(-1);
        }
      }
    },
    [commit],
  );

  if (data === undefined) return null;
  if (data === null || !building) {
    return (
      <>
        <Header title="案件" left={<HeaderLink href={paths.list()}>‹ 一覧</HeaderLink>} />
        <main className="app-main"><p className="error-banner">案件が見つかりません。</p></main>
      </>
    );
  }

  const readOnly = data.status === 'completed';
  const multi = data.buildings.length > 1;
  const site = { siteArea: data.site.siteArea };
  const keyOf = (itemId: string) => entryKey(building.id, itemId);

  const shown = fieldItems.filter((i) => {
    if (f === WHOLE) return isWholeBuilding(i);
    if (isWholeBuilding(i)) return false;
    // 設置する場所が決まっている設備はその階のみ(連結散水=地階、連結送水管=3階以上など)
    return !i.equipment || floorApplies(i.equipment, f);
  });
  const hasWhole = fieldItems.some(isWholeBuilding);
  const defectCount = (fl: FloorKey) =>
    fieldItems.reduce((n, i) => n + defectsOf(data.entries[keyOf(i.id)]).filter((d) => d.floor === fl).length, 0);
  const opening = f !== WHOLE && !f.startsWith('B') ? building.openingRecords.find((r) => r.floor === f) : undefined;

  const openOpenings = () => {
    sessionStorage.setItem(OPENING_HINT_KEY, JSON.stringify({ buildingId: building.id, floor: f }));
    navigate(paths.edit(data.id));
  };

  return (
    <>
      <Header title={data.site.name} left={<HeaderLink href={paths.list()}>‹ 一覧</HeaderLink>}>
        <CaseTabs caseId={data.id} active="check" />
      </Header>

      <main className="app-main check-main field-main">
        {readOnly && <p className="completed-banner">この案件は完了済みです(閲覧のみ。「適否判定」で再開できます)</p>}
        {photoError && (
          <p className="error-banner" role="alert" onClick={() => setPhotoError(null)}>
            {photoError}
          </p>
        )}
        {saveState === 'error' && <p className="error-banner">端末への保存に失敗しました。空き容量を確認してください。</p>}

        {multi && (
          <div className="building-tabs check-building-tabs" role="tablist" aria-label="棟">
            {data.buildings.map((b, i) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={i === bIndex}
                className={`chip${i === bIndex ? ' on' : ''}`}
                onClick={() => {
                  setActiveBuilding(i);
                  setFloor(null);
                  window.scrollTo(0, 0);
                }}
              >
                {buildingName(b, i)}
              </button>
            ))}
          </div>
        )}

        <div className="floor-chips" role="tablist" aria-label="階">
          {hasWhole && (
            <FloorChip label="棟全体" on={f === WHOLE} count={defectCount(WHOLE)} onClick={() => setFloor(WHOLE)} />
          )}
          {floors.map((fl) => (
            <FloorChip key={fl} label={floorLabel(fl)} on={f === fl} count={defectCount(fl)} onClick={() => setFloor(fl)} />
          ))}
          <span className={`save-state ${saveState}`}>
            {saveState === 'saved' ? '保存済み' : saveState === 'saving' ? '保存中…' : '保存失敗'}
          </span>
        </div>
        <p className="field-hint">
          {f === WHOLE ? '棟全体' : floorLabel(f)}で見る項目です。不備があるときだけ「＋ 不備」で入力してください(適否は「適否判定」で決めます)。
        </p>

        {f !== WHOLE && !f.startsWith('B') && (
          <section className="section field-opening">
            <h2 className="section-title">有効開口部(無窓階の判定)</h2>
            <p>{opening ? formatJudgement(judgeRecord(opening)) : 'この階は未記録'}</p>
            {!readOnly && (
              <button type="button" className="secondary-btn" onClick={openOpenings}>
                {opening ? 'この階の有効開口部を修正' : 'この階の有効開口部を入力'}
              </button>
            )}
          </section>
        )}

        {shown.length === 0 && <p className="muted center">この{f === WHOLE ? '棟' : '階'}で見る項目はありません。</p>}
        {groupByCategory(shown).map((g) => (
          <section key={g.category} className="section check-section">
            <h2 className="section-title">{CATEGORY_LABELS[g.category]}</h2>
            {g.items.map((item) => (
              <FieldItem
                key={item.id}
                item={item}
                building={building}
                floor={f}
                floors={floors}
                site={site}
                entry={data.entries[keyOf(item.id)]}
                readOnly={readOnly}
                pendingPhotos={pendingPhotos[keyOf(item.id)] ?? 0}
                onAddDefect={(kind) => commit((c) => addFloorDefect(c, keyOf(item.id), { floor: f, kind, memo: '' }))}
                onChangeDefect={(id, patch) => commit((c) => updateFloorDefect(c, keyOf(item.id), id, patch))}
                onRemoveDefect={(id) => commit((c) => removeFloorDefect(c, keyOf(item.id), id))}
                onField={(fieldKey, v) => commit((c) => updateEntryField(c, keyOf(item.id), fieldKey, v))}
                onAddPhotos={(files) => void onAddPhotos(keyOf(item.id), files, f === WHOLE ? '棟全体' : floorLabel(f))}
                onRemovePhoto={(id) => {
                  commit((c) => removeEntryPhoto(c, keyOf(item.id), id));
                  void deletePhoto(id).catch(() => undefined);
                }}
                onPhotoCaption={(id, caption) => commit((c) => setPhotoCaption(c, keyOf(item.id), id, caption))}
              />
            ))}
          </section>
        ))}
      </main>

      <footer className="action-bar buttons">
        <button type="button" className="secondary-btn" onClick={() => setShowingRefs(true)}>
          参考資料
        </button>
        <a className="primary-btn" href={paths.judge(data.id)}>
          適否判定へ
        </a>
      </footer>
      {showingRefs && <ReferenceSheet onClose={() => setShowingRefs(false)} />}
    </>
  );
}

function FloorChip({ label, on, count, onClick }: { label: string; on: boolean; count: number; onClick: () => void }) {
  return (
    <button type="button" role="tab" aria-selected={on} className={`chip${on ? ' on' : ''}${count ? ' has-defects' : ''}`} onClick={onClick}>
      {label}
      {count > 0 && <span className="defect-count" aria-label={`不備 ${count} 件`}>{count}</span>}
    </button>
  );
}

function FieldItem(props: {
  item: ChecklistItem;
  building: BuildingInfo;
  floor: FloorKey;
  floors: FloorKey[];
  site: { siteArea?: number };
  entry: CheckEntry | undefined;
  readOnly: boolean;
  pendingPhotos: number;
  onAddDefect: (kind: string) => void;
  onChangeDefect: (id: string, patch: Partial<Pick<FloorDefect, 'kind' | 'memo'>>) => void;
  onRemoveDefect: (id: string) => void;
  onField: (fieldKey: string, v: ItemFieldValue) => void;
  onAddPhotos: (files: File[]) => void;
  onRemovePhoto: (id: string) => void;
  onPhotoCaption: (id: string, caption: string) => void;
}) {
  const { item, building, floor, site, entry, readOnly } = props;
  const defects = defectsOf(entry).filter((d) => d.floor === floor);
  const kinds = defectKinds(item);
  const installed = item.equipment ? building.installedEquipment.includes(item.equipment) : undefined;
  const required = item.equipment && floor !== WHOLE ? requiredOnFloor(building, item.equipment, floor, site) : false;
  // この階の写真(コメントが階の名前で始まるもの)
  const label = floor === WHOLE ? '棟全体' : floorLabel(floor);
  const photoIds = (entry?.photoIds ?? NO_IDS).filter((id) => (entry?.photoCaptions?.[id] ?? '').startsWith(label));
  // 階ごとの入力欄(消火器の設置能力単位)はこの階だけ
  const perFloorFields = floor === WHOLE ? [] : (item.fields ?? []).filter((d) => d.kind === 'perFloorNumber');

  return (
    <article className={`check-card field-card${defects.length ? ' r-nonCompliant' : ''}`}>
      <div className="check-card-head">
        <h3>{item.title}</h3>
        {installed !== undefined && (
          <span className={`install-badge small ${installed ? 'installed' : 'required'}`}>
            {installed ? '設置済み' : '未設置'}
            {required && '・この階 要'}
          </span>
        )}
      </div>
      <details className="check-legal">
        <summary>確認のポイント</summary>
        <p className="check-point">{item.checkPoint}</p>
      </details>
      {perFloorFields.map((def) => (
        <ItemField
          key={def.key}
          def={def}
          value={entry?.fields?.[def.key]}
          counts={entry?.fields?.[incrementCountsKey(def.key)]}
          floors={[floor]}
          readOnly={readOnly}
          onChange={(v) => props.onField(def.key, v)}
          onCounts={(v) => props.onField(incrementCountsKey(def.key), v)}
        />
      ))}
      {defects.map((d) => (
        <div key={d.id} className="defect-row">
          {kinds.length > 0 && (
            <div className="defect-kinds" role="radiogroup" aria-label="不備の種類">
              {kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={d.kind === k}
                  disabled={readOnly}
                  className={`kind-chip${d.kind === k ? ' on' : ''}`}
                  onClick={() => props.onChangeDefect(d.id, { kind: d.kind === k ? '' : k })}
                >
                  {k}
                </button>
              ))}
            </div>
          )}
          <div className="defect-memo-row">
            <input
              type="text"
              className="defect-memo"
              value={d.memo}
              disabled={readOnly}
              placeholder="場所・内容(例:電気室、標識破損)"
              aria-label={`${item.title}の不備の場所・内容`}
              onChange={(e) => props.onChangeDefect(d.id, { memo: e.target.value })}
            />
            {!readOnly && (
              <button
                type="button"
                className="defect-remove"
                aria-label="この不備を消す"
                onClick={() => {
                  if (!d.kind && !d.memo.trim()) props.onRemoveDefect(d.id);
                  else if (confirm('この不備を消しますか?')) props.onRemoveDefect(d.id);
                }}
              >
                ×
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="field-actions">
        {!readOnly && (
          <button type="button" className="secondary-btn add-defect" onClick={() => props.onAddDefect('')}>
            ＋ 不備
          </button>
        )}
        <PhotoStrip
          title={`${item.title}(${label})`}
          photoIds={photoIds}
          captions={entry?.photoCaptions ?? NO_CAPTIONS}
          readOnly={readOnly}
          pending={props.pendingPhotos}
          onAdd={props.onAddPhotos}
          onRemove={props.onRemovePhoto}
          onCaption={props.onPhotoCaption}
        />
      </div>
    </article>
  );
}
