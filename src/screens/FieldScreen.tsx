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
import { WarekiDateInput } from '../components/WarekiDateInput';
import { photoFieldKey, RecordCard } from '../components/OpeningRecordsInput';
import type { MoveTarget } from '../components/PhotoStrip';
import { withCaption, withoutPhoto } from '../components/formPhotos';
import type { FormPhotoHandlers } from '../components/formPhotos';
import type { BuildingFormState } from '../logic/buildingForm';
import { ReferenceSheet } from '../components/ReferenceSheet';
import { CATEGORY_LABELS, getChecklistItem } from '../data/checklistItems';
import { groupByCategory } from '../logic/extractChecklist';
import { floorApplies, requiredOnFloor } from '../logic/floorRequirements';
import { floorKeys, floorLabel, incrementCountsKey } from '../logic/floors';
import {
  addEntryPhoto,
  addEquipmentRecord,
  addFloorDefect,
  buildingName,
  checklistOf,
  entryKey,
  newId,
  removeEntryPhoto,
  removeEquipmentRecord,
  removeFloorDefect,
  setOpeningRecord,
  addPhotoToOpening,
  moveEquipmentPhoto,
  moveEntryPhotoToRecord,
  moveRecordPhotoToEntry,
  setPhotoCaption,
  updateEntryField,
  updateEquipmentRecord,
  updateFloorDefect,
} from '../logic/inspectionCase';
import {
  emptyOpeningRecord,
  judgeRecordForm,
  openingPlace,
  toOpeningRecordForms,
  validateOpeningRecords,
  windowlessFloors,
  type OpeningRecordForm,
} from '../logic/openings';
import { defectKinds, defectsOf, hasEquipmentRecords, isPreCheck, isWholeBuilding, RECORD_ITEMS, recordName, recordsOf } from '../logic/phases';
import { processImage } from '../photos/processImage';
import { paths } from '../router';
import { deletePhoto, getCase, saveCase, savePhoto } from '../storage/caseStore';
import type { BuildingInfo, CheckEntry, ChecklistItem, EquipmentRecord, FloorDefect, FloorKey, InspectionCase, ItemFieldValue } from '../types/inspection';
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
    /** recordId を渡すと、その設備等の記録(届出ごと)の写真として足す */
    async (key: string, files: File[], caption: string, recordId?: string) => {
      const cid = current.current?.id;
      if (!cid) return;
      setPhotoError(null);
      const pendingKey = recordId ? `${key}#${recordId}` : key;
      const bump = (n: number) => setPendingPhotos((p) => ({ ...p, [pendingKey]: Math.max(0, (p[pendingKey] ?? 0) + n) }));
      bump(files.length);
      for (const file of files) {
        try {
          const img = await processImage(file);
          const id = newId();
          await savePhoto({ id, caseId: cid, itemId: key, ...img, createdAt: new Date().toISOString() });
          // 写真のコメントに階を入れておく(この階の写真として表示し、Excel の写真シートにも出る)
          if (recordId) {
            commit((c) =>
              updateEquipmentRecord(c, key, recordId, (r) => ({
                photoIds: [...(r.photoIds ?? []), id],
                photoCaptions: caption ? { ...r.photoCaptions, [id]: caption } : (r.photoCaptions ?? {}),
              })),
            );
          } else commit((c) => setPhotoCaption(addEntryPhoto(c, key, id), key, id, caption));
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
  /** 設備等の記録の写真の移し先:この棟の記録すべて(別の階・別の設備も。キーは「結果キー#記録ID」) */
  const recordTargets: MoveTarget[] = fieldItems.filter(hasEquipmentRecords).flatMap((item) => {
    const list = recordsOf(data.entries[keyOf(item.id)]);
    return list.map((r) => {
      const n = list.filter((x) => x.floor === r.floor).indexOf(r) + 1;
      const where = [floorLabel(r.floor), r.place.trim()].filter(Boolean).join(' ');
      return { key: `${keyOf(item.id)}#${r.id}`, label: `${where} ${recordName(item.id, r)} 記録${n}` };
    });
  });

  const shown = fieldItems.filter((i) => {
    if (f === WHOLE) return isWholeBuilding(i);
    if (isWholeBuilding(i)) return false;
    // 設置する場所が決まっている設備はその階のみ(連結散水=地階、連結送水管=3階以上など)
    return !i.equipment || floorApplies(i.equipment, f);
  });
  const hasWhole = fieldItems.some(isWholeBuilding);
  const defectCount = (fl: FloorKey) =>
    fieldItems.reduce((n, i) => n + defectsOf(data.entries[keyOf(i.id)]).filter((d) => d.floor === fl).length, 0);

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
          <FieldOpening
            key={`${building.id}:${f}`}
            caseId={data.id}
            building={building}
            floor={f}
            readOnly={readOnly}
            commit={commit}
            onError={setPhotoError}
          />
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
                onAddRecord={() =>
                  commit((c) =>
                    addEquipmentRecord(c, keyOf(item.id), {
                      floor: f,
                      place: '',
                      date: '',
                      number: '',
                      ...(item.id === 'FU-005' ? { facility: 'substation' as const } : {}),
                      ...(RECORD_ITEMS[item.id]?.quantity ? { quantity: '' } : {}),
                    }),
                  )
                }
                onChangeRecord={(id, patch) => commit((c) => updateEquipmentRecord(c, keyOf(item.id), id, patch))}
                onRemoveRecord={(id) => {
                  const rec = recordsOf(data.entries[keyOf(item.id)]).find((r) => r.id === id);
                  commit((c) => removeEquipmentRecord(c, keyOf(item.id), id));
                  for (const pid of rec?.photoIds ?? []) void deletePhoto(pid).catch(() => undefined);
                }}
                itemPhotoMove={
                  hasEquipmentRecords(item) && recordTargets.length
                    ? {
                        targets: recordTargets,
                        move: (pid, toKey) => {
                          const [toEntry, toRec] = toKey.split('#');
                          commit((c) => moveEntryPhotoToRecord(c, keyOf(item.id), pid, { key: toEntry, recordId: toRec }));
                        },
                      }
                    : undefined
                }
                recordPhotos={{
                  // 移し先には、この項目の写真(不備などの写真)も入れる
                  targets: [
                    { key: `${keyOf(item.id)}#${ITEM_PHOTOS}`, label: `${floorLabel(f)} ${item.title}(不備などの写真)` },
                    ...recordTargets,
                  ],
                  move: (recId, pid, toKey) => {
                    const [toEntry, toRec] = toKey.split('#');
                    commit((c) =>
                      toRec === ITEM_PHOTOS
                        ? moveRecordPhotoToEntry(c, toEntry, recId, pid, floorLabel(f))
                        : moveEquipmentPhoto(c, { key: keyOf(item.id), recordId: recId }, { key: toEntry, recordId: toRec }, pid),
                    );
                  },
                  pending: (recId) => pendingPhotos[`${keyOf(item.id)}#${recId}`] ?? 0,
                  add: (recId, files) => void onAddPhotos(keyOf(item.id), files, floorLabel(f), recId),
                  remove: (recId, pid) => {
                    commit((c) => updateEquipmentRecord(c, keyOf(item.id), recId, (r) => withoutPhoto({ photoIds: r.photoIds ?? [], photoCaptions: r.photoCaptions ?? {} }, pid)));
                    void deletePhoto(pid).catch(() => undefined);
                  },
                  caption: (recId, pid, caption) =>
                    commit((c) => updateEquipmentRecord(c, keyOf(item.id), recId, (r) => withCaption({ photoCaptions: r.photoCaptions ?? {} }, pid, caption))),
                }}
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
  onChangeDefect: (id: string, patch: Partial<Pick<FloorDefect, 'place' | 'kind' | 'memo'>>) => void;
  onRemoveDefect: (id: string) => void;
  onAddRecord: () => void;
  onChangeRecord: (id: string, patch: Partial<Omit<EquipmentRecord, 'id' | 'floor'>>) => void;
  onRemoveRecord: (id: string) => void;
  recordPhotos: RecordPhotoHandlers;
  /** 項目の写真(不備などの写真)を設備等の記録へ移す(記録のある項目のみ) */
  itemPhotoMove?: { targets: MoveTarget[]; move: (photoId: string, toKey: string) => void };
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
      {floor !== WHOLE && hasEquipmentRecords(item) && (
        <EquipmentRecords
          item={item}
          records={recordsOf(entry).filter((r) => r.floor === floor)}
          readOnly={readOnly}
          onAdd={props.onAddRecord}
          onChange={props.onChangeRecord}
          onRemove={props.onRemoveRecord}
          photos={props.recordPhotos}
        />
      )}
      {defects.map((d) => (
        <div key={d.id} className="defect-row">
          <div className="defect-memo-row">
            <span className="defect-floor">{label}</span>
            <input
              type="text"
              className="defect-memo"
              value={d.place ?? ''}
              disabled={readOnly}
              placeholder="場所(例:事務室前)"
              aria-label={`${item.title}の不備の場所`}
              onChange={(e) => props.onChangeDefect(d.id, { place: e.target.value })}
            />
            {!readOnly && (
              <button
                type="button"
                className="defect-remove"
                aria-label="この不備を消す"
                onClick={() => {
                  if (!d.kind && !d.memo.trim() && !(d.place ?? '').trim()) props.onRemoveDefect(d.id);
                  else if (confirm('この不備を消しますか?')) props.onRemoveDefect(d.id);
                }}
              >
                ×
              </button>
            )}
          </div>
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
          <input
            type="text"
            className="defect-memo wide"
            value={d.memo}
            disabled={readOnly}
            placeholder="内容(例:表示灯球切れ)"
            aria-label={`${item.title}の不備の内容`}
            onChange={(e) => props.onChangeDefect(d.id, { memo: e.target.value })}
          />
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
          moveTargets={props.itemPhotoMove?.targets}
          onMove={props.itemPhotoMove?.move}
        />
      </div>
    </article>
  );
}

/** 写真の移し先のキーで、項目の写真(不備などの写真)を表す記録ID */
const ITEM_PHOTOS = 'item';

/** 設備等の記録(届出ごと)の写真の操作 */
interface RecordPhotoHandlers {
  /** 移し先(キーは「結果キー#記録ID」) */
  targets: MoveTarget[];
  move: (recordId: string, photoId: string, toKey: string) => void;
  pending: (recordId: string) => number;
  add: (recordId: string, files: File[]) => void;
  remove: (recordId: string, photoId: string) => void;
  caption: (recordId: string, photoId: string, caption: string) => void;
}

/**
 * 火を使用する設備等・少量危険物・指定可燃物の記録(1台・1か所ごとに場所・届出年月日・届出番号、少量危険物・指定可燃物は数量)。
 * 台帳裏の各種届出事項に1件1行で書く(試験版:2027年1月2日、利用者の指示)
 */
function EquipmentRecords(props: {
  item: ChecklistItem;
  records: EquipmentRecord[];
  readOnly: boolean;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<Omit<EquipmentRecord, 'id' | 'floor'>>) => void;
  onRemove: (id: string) => void;
  photos: RecordPhotoHandlers;
}) {
  const { item, records, readOnly, photos } = props;
  const quantity = RECORD_ITEMS[item.id]?.quantity;
  return (
    <div className="equipment-records">
      {records.map((r, i) => (
        <div key={r.id} className="equipment-record">
          <div className="equipment-record-head">
            <span>記録 {i + 1}</span>
            {!readOnly && (
              <button
                type="button"
                className="defect-remove"
                aria-label="この記録を消す"
                onClick={() => {
                  if (confirm('この記録を消しますか?')) props.onRemove(r.id);
                }}
              >
                ×
              </button>
            )}
          </div>
          {item.id === 'FU-005' && (
            <div className="defect-kinds" role="radiogroup" aria-label="変電設備・発電設備">
              {(
                [
                  ['substation', '変電設備'],
                  ['generator', '発電設備'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={(r.facility ?? 'substation') === v}
                  disabled={readOnly}
                  className={`kind-chip record${(r.facility ?? 'substation') === v ? ' on' : ''}`}
                  onClick={() => props.onChange(r.id, { facility: v })}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <label className="record-field">
            <span>場所</span>
            <input type="text" value={r.place} disabled={readOnly} placeholder="例:電気室" onChange={(e) => props.onChange(r.id, { place: e.target.value })} />
          </label>
          {quantity && (
            <label className="record-field">
              <span>数量</span>
              <input
                type="text"
                value={r.quantity ?? ''}
                disabled={readOnly}
                placeholder="例:灯油 400L"
                onChange={(e) => props.onChange(r.id, { quantity: e.target.value })}
              />
            </label>
          )}
          <div className="record-field stacked">
            <span>届出年月日</span>
            <WarekiDateInput label="届出年月日" value={r.date} disabled={readOnly} onChange={(date) => props.onChange(r.id, { date })} />
          </div>
          <label className="record-field">
            <span>届出番号</span>
            <span className="record-number">
              第
              <input
                type="text"
                inputMode="numeric"
                value={r.number}
                disabled={readOnly}
                onChange={(e) => props.onChange(r.id, { number: e.target.value })}
              />
              号
            </span>
          </label>
          <PhotoStrip
            title={`${recordName(item.id, r)} 記録${i + 1}`}
            photoIds={r.photoIds ?? []}
            captions={r.photoCaptions ?? NO_CAPTIONS}
            readOnly={readOnly}
            pending={photos.pending(r.id)}
            onAdd={(files) => photos.add(r.id, files)}
            onRemove={(pid) => photos.remove(r.id, pid)}
            onCaption={(pid, caption) => photos.caption(r.id, pid, caption)}
            moveTargets={photos.targets.filter((t) => !t.key.endsWith(`#${r.id}`))}
            onMove={(pid, to) => photos.move(r.id, pid, to)}
          />
        </div>
      ))}
      {!readOnly && (
        <button type="button" className="secondary-btn add-record" onClick={props.onAdd}>
          ＋ 設備を記録(場所・届出番号)
        </button>
      )}
    </div>
  );
}

/**
 * 有効開口部(無窓階の判定)を、この階の画面の中で入力する(試験版:2027年1月2日、利用者の指示。記録は棟の有効開口部の1か所)。
 * 入力欄は対象物情報で使っていたものと同じ。入力のたびに保存し、確定した無窓階の判定が新たに出たら「無窓階あり」をオンにする
 */
function FieldOpening(props: {
  caseId: string;
  building: BuildingInfo;
  floor: FloorKey;
  readOnly: boolean;
  commit: (update: (c: InspectionCase) => InspectionCase) => void;
  onError: (msg: string | null) => void;
}) {
  const { caseId, building, floor, readOnly, commit, onError } = props;
  const floorArea = (): string => {
    const v = building.floorAreas?.[floor];
    return v === undefined ? '' : String(v);
  };
  const saved = building.openingRecords.find((r) => r.floor === floor);
  const [form, setForm] = useState<OpeningRecordForm | null>(() => (saved ? toOpeningRecordForms([saved])[0] : null));
  // 記録済みの階は閉じた状態で始める(開口部が多いと設備の項目まで遠くなるため。2027年1月2日、利用者の指示)
  const [open, setOpen] = useState(!saved);
  const section = useRef<HTMLElement>(null);
  const [pending, setPending] = useState<Record<string, number>>({});
  const latest = useRef(form);
  latest.current = form;

  /** 入力を保存する(数値でない欄は保存せず、入力欄に注意を出す) */
  const apply = (next: OpeningRecordForm | null) => {
    const before = latest.current;
    latest.current = next;
    setForm(next);
    const { records } = validateOpeningRecords(next ? [next] : [], [floor]);
    const became = !!next && windowlessFloors([next]).length > 0 && !(before && windowlessFloors([before]).length > 0);
    commit((c) => setOpeningRecord(c, building.id, floor, records[0] ?? null, became));
  };

  // 写真:保存してから、その時点の入力に写真IDを足す
  const asState = (r: OpeningRecordForm) => ({ openingRecords: [r] }) as unknown as BuildingFormState;
  const photos: FormPhotoHandlers = {
    pending: (key) => pending[key] ?? 0,
    add: (key, files, attach) => {
      void (async () => {
        onError(null);
        const bump = (n: number) => setPending((p) => ({ ...p, [key]: Math.max(0, (p[key] ?? 0) + n) }));
        bump(files.length);
        for (const file of files) {
          try {
            const img = await processImage(file);
            const id = newId();
            await savePhoto({ id, caseId, itemId: key, ...img, createdAt: new Date().toISOString() });
            const cur = latest.current;
            if (cur) apply(attach(asState(cur), id).openingRecords[0]);
          } catch (e) {
            onError(e instanceof Error ? `写真を追加できませんでした(${e.message})` : '写真を追加できませんでした');
          } finally {
            bump(-1);
          }
        }
      })();
    },
    remove: (ids, detach) => {
      const cur = latest.current;
      if (cur && detach) apply(detach(asState(cur)).openingRecords[0]);
      for (const id of ids) void deletePhoto(id).catch(() => undefined);
    },
  };

  /**
   * 写真の移し先:この階の全景・開口部と、同じ棟のほかの階(記録済み)の全景・開口部
   * (撮る欄を間違えたとき用。試験版:2027年1月2日、利用者の指示)
   */
  const label = (f: string, o?: Parameters<typeof openingPlace>[0], i?: number) =>
    `${floorLabel(f)} ${o ? `開口部${(i ?? 0) + 1}${openingPlace(o) ? `(${openingPlace(o)})` : ''}` : '全景'}`;
  const targets: MoveTarget[] = [];
  if (form) {
    targets.push({ key: photoFieldKey(form.id), label: label(floor) });
    form.openings.forEach((o, i) => targets.push({ key: photoFieldKey(form.id, o.id), label: label(floor, o, i) }));
  }
  for (const r of building.openingRecords) {
    if (r.floor === floor) continue;
    targets.push({ key: photoFieldKey(r.id), label: label(r.floor) });
    r.openings.forEach((o, i) => targets.push({ key: photoFieldKey(r.id, o.id), label: label(r.floor, o, i) }));
  }
  const movePhoto = (photoId: string, fromKey: string, toKey: string) => {
    const cur = latest.current;
    if (!cur) return;
    const [, fromOpening] = fromKey.split('|');
    const [toRecord, toOpening] = toKey.split('|');
    const caption = (fromOpening ? cur.openings.find((o) => o.id === fromOpening)?.photoCaptions : cur.photoCaptions)?.[photoId] ?? '';
    const strip = <T extends { photoIds: string[]; photoCaptions: Record<string, string> }>(x: T): T =>
      fromOpening ? x : withoutPhoto(x, photoId);
    // 移し元から外す
    let next: OpeningRecordForm = {
      ...strip(cur),
      openings: cur.openings.map((o) => (o.id === fromOpening ? withoutPhoto(o, photoId) : o)),
    };
    if (toRecord === cur.id) {
      // 同じ階の中で移す
      const add = <T extends { photoIds: string[]; photoCaptions: Record<string, string> }>(x: T): T => ({
        ...x,
        photoIds: [...x.photoIds, photoId],
        photoCaptions: caption ? { ...x.photoCaptions, [photoId]: caption } : x.photoCaptions,
      });
      next = toOpening ? { ...next, openings: next.openings.map((o) => (o.id === toOpening ? add(o) : o)) } : add(next);
      apply(next);
      return;
    }
    const toFloor = building.openingRecords.find((r) => r.id === toRecord)?.floor;
    if (!toFloor) return;
    apply(next);
    commit((c) => addPhotoToOpening(c, building.id, toFloor, toOpening || undefined, photoId, caption));
  };

  const errors = form ? validateOpeningRecords([form], [floor]).errors : {};
  const j = form ? judgeRecordForm(form) : null;
  const summary = !form
    ? '未記録'
    : [
        j?.result ? (j.result === 'windowless' ? '無窓階' : '普通階') + (j.unmeasured ? '(暫定)' : '') : '判定なし',
        `開口部${form.openings.length}件`,
        form.photoIds.length + form.openings.reduce((n, o) => n + o.photoIds.length, 0)
          ? `写真${form.photoIds.length + form.openings.reduce((n, o) => n + o.photoIds.length, 0)}枚`
          : '',
      ]
        .filter(Boolean)
        .join('・');
  const close = () => {
    setOpen(false);
    // 閉じたら見出しが画面に入るように戻す(下のほうで閉じたとき、設備の項目へすぐ移れるように)
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  };
  return (
    <section ref={section} className="section field-opening">
      {form ? (
        <button
          type="button"
          className={`opening-toggle field-opening-toggle${j?.result ? ` ${j.result}` : ''}`}
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <span className="opening-toggle-text">
            <span>有効開口部(無窓階の判定)</span>
            <small>{summary}</small>
          </span>
          <span className="opening-toggle-mark" aria-hidden="true">
            {open ? '▾' : '▸'}
          </span>
        </button>
      ) : (
        <h2 className="section-title">有効開口部(無窓階の判定)</h2>
      )}
      {!form && (
        <>
          <p className="muted">この階は未記録です。</p>
          {!readOnly && (
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setOpen(true);
                apply({ ...emptyOpeningRecord(floor), floorArea: floorArea() });
              }}
            >
              この階の有効開口部を入力
            </button>
          )}
        </>
      )}
      {open && form && (
        <fieldset className="field-opening-body" disabled={readOnly}>
          <RecordCard
            record={form}
            target={{ buildingId: building.id, photos, move: { targets, onMove: movePhoto } }}
            floorAreas={{ [floor]: floorArea() }}
            floors={[floor]}
            usedFloors={[]}
            errors={errors}
            onChange={(r) => apply({ ...r, floor })}
            onRemove={() => {
              const ids = [...form.photoIds, ...form.openings.flatMap((o) => o.photoIds)];
              apply(null);
              for (const id of ids) void deletePhoto(id).catch(() => undefined);
            }}
          />
          <button type="button" className="secondary-btn field-opening-close" onClick={close}>
            ▴ 有効開口部を閉じる
          </button>
        </fieldset>
      )}
    </section>
  );
}
