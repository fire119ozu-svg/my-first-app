/**
 * 指導文の選択(判定「否」の項目)。
 * 標準の指導文・この項目の例文・自分で追加した文・その他の例文から選び、選んだ順に指導事項(様式第5号)へ記載する。
 * 自分で追加した文は端末に覚えておき、次の案件でも選べる。
 */
import { useState } from 'react';
import { INSTRUCTION_EXAMPLE_GROUPS, examplesFor } from '../data/instructionExamples';
import { addCustomInstruction, loadCustomInstructions, removeCustomInstruction } from '../storage/customInstructions';

interface Props {
  itemId: string;
  title: string;
  /** 標準の指導文(何も選ばないときに記載される文) */
  standard: string;
  selected: string[];
  readOnly: boolean;
  onChange: (next: string[]) => void;
  onClose: () => void;
}

function Option(props: { text: string; on: boolean; readOnly: boolean; onToggle: () => void; extra?: React.ReactNode }) {
  return (
    <li className={`instr-option${props.on ? ' on' : ''}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={props.on}
        disabled={props.readOnly}
        className="instr-option-btn"
        onClick={props.onToggle}
      >
        <span className="instr-check" aria-hidden="true">
          {props.on ? '✓' : ''}
        </span>
        <span className="instr-text">{props.text}</span>
      </button>
      {props.extra}
    </li>
  );
}

export function InstructionSheet({ itemId, title, standard, selected, readOnly, onChange, onClose }: Props) {
  const [custom, setCustom] = useState(() => loadCustomInstructions(itemId));
  const [draft, setDraft] = useState('');
  const examples = examplesFor(itemId);
  const toggle = (text: string) => onChange(selected.includes(text) ? selected.filter((x) => x !== text) : [...selected, text]);
  const move = (i: number, d: -1 | 1) => {
    const next = [...selected];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
  };
  const add = () => {
    const t = draft.trim();
    if (!t) return;
    setCustom(addCustomInstruction(itemId, t));
    if (!selected.includes(t)) onChange([...selected, t]);
    setDraft('');
  };
  const option = (text: string, extra?: React.ReactNode) => (
    <Option key={text} text={text} on={selected.includes(text)} readOnly={readOnly} onToggle={() => toggle(text)} extra={extra} />
  );

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="sheet instr-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="instr-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="instr-title">指導文の選択</h2>
        <p className="instr-item">{title}</p>

        <section className="instr-selected" aria-label="選んだ指導文">
          <h3>指導事項に記載する文</h3>
          {selected.length === 0 ? (
            <p className="muted small">未選択のため、標準の指導文を記載します。</p>
          ) : (
            <ol>
              {selected.map((t, i) => (
                <li key={t}>
                  <span className="instr-text">{t}</span>
                  {!readOnly && (
                    <span className="instr-tools">
                      <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`${i + 1}番目の文を上へ`}>
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={i === selected.length - 1}
                        onClick={() => move(i, 1)}
                        aria-label={`${i + 1}番目の文を下へ`}
                      >
                        ↓
                      </button>
                      <button type="button" onClick={() => toggle(t)} aria-label={`${i + 1}番目の文を外す`}>
                        ×
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <h3>標準の指導文</h3>
        <ul className="instr-list">{option(standard)}</ul>

        {examples.filter((t) => t !== standard).length > 0 && (
          <>
            <h3>この項目の例文</h3>
            <ul className="instr-list">{examples.filter((t) => t !== standard).map((t) => option(t))}</ul>
          </>
        )}

        <h3>自分で追加した文</h3>
        {custom.length > 0 && (
          <ul className="instr-list">
            {custom.map((t) =>
              option(
                t,
                !readOnly && (
                  <button
                    type="button"
                    className="instr-delete"
                    onClick={() => {
                      if (confirm('この文を「自分で追加した文」から削除しますか?\n(この案件で選んでいる文はそのまま残ります)')) {
                        setCustom(removeCustomInstruction(itemId, t));
                      }
                    }}
                  >
                    一覧から削除
                  </button>
                ),
              ),
            )}
          </ul>
        )}
        {!readOnly && (
          <div className="instr-add">
            <textarea
              rows={3}
              value={draft}
              placeholder="指導文を入力(例:〜を改修すること。)"
              aria-label="追加する指導文"
              onChange={(e) => setDraft(e.target.value)}
            />
            <button type="button" className="secondary-btn wide" disabled={!draft.trim()} onClick={add}>
              追加して選ぶ
            </button>
            <p className="muted small">追加した文はこの端末に保存され、次の案件でもこの項目で選べます。</p>
          </div>
        )}

        <details className="instr-others">
          <summary>その他の例文(他の項目・項目に当てはまらない文)</summary>
          {INSTRUCTION_EXAMPLE_GROUPS.map((g) => (
            <details key={g.title} className="instr-group">
              <summary>{g.title}</summary>
              <ul className="instr-list">{g.examples.map((e) => option(e.text))}</ul>
            </details>
          ))}
        </details>

        <button type="button" className="primary-btn wide instr-close" onClick={onClose}>
          閉じる
        </button>
      </div>
    </div>
  );
}
