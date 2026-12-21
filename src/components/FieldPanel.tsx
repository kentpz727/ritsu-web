import { useEffect, useState } from 'react';
import { isMissField } from '../lib/calc/scoring.ts';
import { listKeyOf } from '../lib/config/boxGeometry.ts';
import {
  GENERIC_SLOTS,
  PRESET_FIELDS,
  type ConfigCategory,
  type ConfigFieldType,
  type OcrRect,
} from '../lib/config/types.ts';
import type { BoxEditorController } from './useBoxEditor.ts';

function KeyInput({ value, onCommit }: { value: string; onCommit: (next: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  return (
    <input
      className="input"
      value={draft}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (next.trim() !== '') onCommit(next);
      }}
      onBlur={() => {
        const trimmed = draft.trim();
        if (!trimmed) setDraft(value);
        else if (trimmed !== value) onCommit(trimmed);
      }}
    />
  );
}

/** Slots, per-category field CRUD, weighting, and add-metric form (P-10). */
export function FieldPanel({ ed }: { ed: BoxEditorController }) {
  const { cfg } = ed;
  return (
    <>
      <div className="card" style={{ marginTop: 16 }}>
        <h2>Score fields</h2>
        {GENERIC_SLOTS.map(({ key, label }) => {
          const isSet = cfg ? (cfg as unknown as Record<string, OcrRect | null>)[key] != null : false;
          return (
            <div className="board-row" key={key}>
              <span className="mini">
                {label}
              </span>
              <span className="mini-sub" style={{ marginLeft: 'auto' }}>
                {isSet ? 'Set' : 'Cleared'}
              </span>
              <button className="btn" onClick={() => ed.setSel(key)}>
                Select
              </button>
              {isSet ? (
                <button className="btn" onClick={() => ed.clearSlot(key)}>
                  Clear
                </button>
              ) : (
                <button className="btn" onClick={() => ed.restoreSlot(key)}>
                  Restore
                </button>
              )}
            </div>
          );
        })}
        <div className="row" style={{ marginTop: 8 }}>
          <label style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={cfg?.useRankOcr ?? true}
              onChange={(e) => cfg && void ed.persist({ ...cfg, useRankOcr: e.target.checked })}
            />{' '}
            OCR score rank
          </label>
          <label style={{ fontSize: 12 }}>
            <input
              type="checkbox"
              checked={cfg?.useAccuracyOcr ?? false}
              onChange={(e) => cfg && void ed.persist({ ...cfg, useAccuracyOcr: e.target.checked })}
            />{' '}
            OCR accuracy (else computed)
          </label>
        </div>
      </div>

      {(['Judgment', 'Metric', 'Misc'] as const).map((cat) => (
        <div className="card" key={cat}>
          <h2>{cat === 'Misc' ? 'Other fields' : `${cat}s`}</h2>
          {cat === 'Judgment' && (
            <details className="help">
              <summary>How weights work</summary>
              <p>Without OCR accuracy, accuracy is the weighted average of judgments. Weight 1 is a full hit; a miss has weight 0. Without a combo box, combo counts hits.</p>
            </details>
          )}
          {cat === 'Judgment' && (cfg?.judgments?.length ?? 0) >= 2 && (
            <div className="row" style={{ marginBottom: 8 }}>
              <button
                className="more-link"
                title="Descending weights 1.0 → 0.0 across judgment order"
                onClick={() => {
                  if (confirm('Overwrite all judgment weights with descending 1.0 → 0.0?')) ed.autoWeights();
                }}
              >
                Auto weights
              </button>
            </div>
          )}
          {(cfg?.[listKeyOf(cat)] ?? []).map((f, i) => (
            <div
              className="board-row"
              key={i}
              style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}
            >
              <label style={{ fontSize: 11, flex: '1 1 120px' }}>
                Label
                <input
                  className="input"
                  value={f.label}
                  onChange={(e) => ed.updateField(cat, i, { label: e.target.value })}
                />
              </label>
              <label style={{ fontSize: 11, flex: '1 1 110px' }}>
                Key
                <KeyInput value={f.key} onCommit={(next) => ed.updateField(cat, i, { key: next })} />
              </label>
              <label style={{ fontSize: 11 }}>
                Category
                <select
                  className="input"
                  value={cat}
                  onChange={(e) => ed.moveField(cat, i, e.target.value as 'Judgment' | 'Metric' | 'Misc')}
                >
                  <option value="Judgment">Judgment</option>
                  <option value="Metric">Metric</option>
                  <option value="Misc">Misc</option>
                </select>
              </label>
              <label style={{ fontSize: 11 }}>
                Type
                <select
                  className="input"
                  value={f.type ?? 'number'}
                  onChange={(e) => ed.updateField(cat, i, { type: e.target.value as ConfigFieldType })}
                >
                  <option value="number">number</option>
                  <option value="text">text</option>
                  <option value="boolean">boolean</option>
                </select>
              </label>
              {f.type === 'boolean' && (
                <>
                  <label style={{ fontSize: 11, maxWidth: 96 }} title="Achievement abbreviation (e.g. FC, AP)">
                    Abbrev
                    <input
                      className="input"
                      placeholder="e.g. FC"
                      value={f.shortLabel ?? ''}
                      onChange={(e) => ed.updateField(cat, i, { shortLabel: e.target.value || undefined })}
                    />
                  </label>
                  <label style={{ fontSize: 11 }} title="Target color for boolean pixel detection">
                    Target color
                    <input
                      className="input"
                      type="color"
                      style={{ width: 44, height: 34, padding: 2 }}
                      value={
                        f.targetColor != null
                          ? `#${((f.targetColor >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`
                          : '#ffffff'
                      }
                      onChange={(e) => {
                        const rgb = Number.parseInt(e.target.value.slice(1), 16);
                        if (Number.isFinite(rgb)) {
                          ed.updateField(cat, i, { targetColor: ((0xff << 24) | rgb) | 0 });
                        }
                      }}
                    />
                  </label>
                  <label style={{ fontSize: 11, minWidth: 110 }} title="Color match threshold (0.0 – 1.0)">
                    Threshold: {(f.threshold ?? 0.1).toFixed(2)}
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      style={{ display: 'block', width: '100%' }}
                      value={f.threshold ?? 0.1}
                      onChange={(e) => ed.updateField(cat, i, { threshold: Number(e.target.value) })}
                    />
                  </label>
                </>
              )}
              {cat === 'Judgment' && (
                <label style={{ fontSize: 11, maxWidth: 90 }}>
                  Weight
                  <input
                    className="input"
                    type="number"
                    step={0.01}
                    min={0}
                    max={1}
                    value={f.weight ?? 0}
                    onChange={(e) => ed.updateField(cat, i, { weight: Number(e.target.value) })}
                  />
                </label>
              )}
              {cat === 'Judgment' && (
                <label
                  style={{ fontSize: 11 }}
                  title="Counts as a miss: excluded from hits in accuracy and combo fallback"
                >
                  <input
                    type="checkbox"
                    checked={isMissField(f)}
                    onChange={(e) => ed.updateField(cat, i, { isMiss: e.target.checked })}
                  />{' '}
                  Miss
                </label>
              )}
              <button className="btn" onClick={() => ed.setSel(`${cat}:${i}`)}>
                Box
              </button>
              <button className="btn" onClick={() => ed.deleteField(cat, i)}>
                Delete
              </button>
            </div>
          ))}
          {(cfg?.[listKeyOf(cat)] ?? []).length === 0 && (
            <p className="muted">None added.</p>
          )}
        </div>
      ))}

      <div className="card">
        <h2>Add a field</h2>
        <div className="row">
          <label style={{ fontSize: 12, flex: '2 1 220px' }}>
            Preset
            <select className="input" value={ed.presetIdx} onChange={(e) => ed.setPresetIdx(Number(e.target.value))}>
              {PRESET_FIELDS.map((p, i) => (
                <option key={`${p.field.key}-${i}`} value={i}>
                  {p.category} · {p.field.label} ({p.field.key})
                </option>
              ))}
              <option value={-1}>Custom…</option>
            </select>
          </label>
          {ed.presetIdx === -1 && (
            <>
              <label style={{ fontSize: 12, flex: '1 1 140px' }}>
                Category
                <select
                  className="input"
                  value={ed.addCat}
                  onChange={(e) => ed.setAddCat(e.target.value as ConfigCategory)}
                >
                  <option>Judgment</option>
                  <option>Metric</option>
                  <option>Misc</option>
                </select>
              </label>
              <label style={{ fontSize: 12, flex: '1 1 120px' }}>
                Key
                <input
                  className="input"
                  value={ed.customKey}
                  onChange={(e) => ed.setCustomKey(e.target.value)}
                  placeholder="mania_keys"
                />
              </label>
              <label style={{ fontSize: 12, flex: '1 1 140px' }}>
                Label
                <input
                  className="input"
                  value={ed.customLabel}
                  onChange={(e) => ed.setCustomLabel(e.target.value)}
                  placeholder="Keys"
                />
              </label>
            </>
          )}
          <button className="btn primary" onClick={ed.addField} disabled={!cfg} style={{ alignSelf: 'flex-end' }}>
            Add
          </button>
        </div>
      </div>
    </>
  );
}
