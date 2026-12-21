import { useParams } from 'react-router-dom';
import { BoxCanvas } from '../components/BoxCanvas.tsx';
import { FieldPanel } from '../components/FieldPanel.tsx';
import { FileButton } from '../components/FileButton.tsx';
import { useBoxEditor } from '../components/useBoxEditor.ts';
import { FIELD_KEYS, MIN_SIZE, clamp01 } from '../lib/config/boxGeometry.ts';
import { fieldEntries } from '../lib/config/types.ts';

// Web port of BoxEditorScreen + EditorViewModel: normalized rect math + live canvas overlay.
// State lives in useBoxEditor; the canvas and field list are presentational (P-10).
export default function BoxEditorPage() {
  const { configId } = useParams();
  const ed = useBoxEditor(configId);
  const { cfg, rect, sel } = ed;

  return (
    <div>
      <h1 className="page-title">Screenshot boxes{cfg ? ` · ${cfg.gameName}` : ''}</h1>
      <p className="sr-only" id="editor-selected-status" aria-live="polite">
        Selected box: <strong>{sel}</strong> — x {rect.x.toFixed(3)}, y {rect.y.toFixed(3)}, w {rect.w.toFixed(3)}, h{' '}
        {rect.h.toFixed(3)}
      </p>
      {ed.msg && <p className="muted" style={{ whiteSpace: 'pre-line' }}>{ed.msg}</p>}
      <div className="row" style={{ marginBottom: 12 }}>
        <FileButton accept="image/*" onChange={(e) => e.target.files?.[0] && ed.onFile(e.target.files[0])}>
          Upload screenshot
        </FileButton>
        <select
          className="input"
          style={{ maxWidth: 280 }}
          value={sel}
          onChange={(e) => ed.setSel(e.target.value)}
          aria-label="Box field"
        >
          {FIELD_KEYS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
          {cfg &&
            fieldEntries(cfg).map(({ key, field, category }) => (
              <option key={key} value={key}>
                {category} · {field.key} ({field.label})
              </option>
            ))}
        </select>
        <button className="btn primary" onClick={ed.save} disabled={!cfg}>
          Save box
        </button>
        <label
          style={{ fontSize: 12 }}
          title="Other fields' saved boxes become unclickable (dimmed); only the selected field can be grabbed"
        >
          <input
            type="checkbox"
            checked={ed.lockOthers}
            onChange={(e) => {
              ed.setLockOthers(e.target.checked);
              localStorage.setItem('ritsu-lock-others', e.target.checked ? '1' : '0');
            }}
          />{' '}
          Lock other boxes
        </label>
      </div>
      <div className="row">
        {(['x', 'y', 'w', 'h'] as const).map((k) => (
          <label key={k} style={{ fontSize: 12 }}>
            {k}
            <input
              className="input"
              type="number"
              step={0.01}
              min={0}
              max={1}
              value={Number(rect[k].toFixed(4))}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw)) return;
                const next = { ...rect };
                if (k === 'x') {
                  next.x = Math.min(clamp01(raw), 1 - next.w);
                } else if (k === 'y') {
                  next.y = Math.min(clamp01(raw), 1 - next.h);
                } else if (k === 'w') {
                  next.w = Math.min(Math.max(clamp01(raw), MIN_SIZE), 1 - next.x);
                } else {
                  next.h = Math.min(Math.max(clamp01(raw), MIN_SIZE), 1 - next.y);
                }
                ed.setRectAndSave(next);
              }}
            />
          </label>
        ))}
      </div>
      <details className="help">
        <summary>Box controls</summary>
        <p>Use Pan to scroll the screenshot. Switch to Edit boxes to draw, move, or resize a box.</p>
        <p id="editor-keyboard-help">On the canvas, use the arrow keys to move, Ctrl or Cmd + arrows to resize, and Shift for larger steps. You can also enter coordinates from 0 to 1 above.</p>
      </details>
      <BoxCanvas
        img={ed.img}
        sel={sel}
        rect={rect}
        cursor={ed.cursor}
        canvasRef={ed.canvasRef}
        canEyedrop={(() => {
          if (!cfg || FIELD_KEYS.includes(sel)) return false;
          const [cat, idx] = sel.split(':');
          const list = cat === 'Judgment' ? cfg.judgments : cat === 'Metric' ? cfg.metrics : cfg.misc;
          return list?.[Number(idx)]?.type === 'boolean';
        })()}
        onSampleColor={ed.sampleColorAt}
        onKeyDown={ed.onCanvasKeyDown}
        onPointerDown={ed.onPointerDown}
        onPointerMove={ed.onPointerMove}
        onEndDrag={ed.endDrag}
      />
      <FieldPanel ed={ed} />
    </div>
  );
}
