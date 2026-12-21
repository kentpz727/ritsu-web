import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { listConfigs, saveFullScoreForActiveConfig } from '../lib/db/dexie.ts';
import {
  loadImage,
  readConfigBoxes,
  getMatchCandidates,
  type BenchField,
  type BenchGeneric,
} from '../lib/ocr/bench.ts';
import { parseGameConfig, type GameConfigData } from '../lib/config/types.ts';
import { calculateAccuracy, parseDifficultySort, universalCombo } from '../lib/calc/scoring.ts';
import { getImagePlayTimestamp } from '../lib/imageTimestamp.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import { subscribePastedFiles } from '../lib/pasteBus.ts';
import { FileButton } from '../components/FileButton.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { OopsieState } from '../components/OopsieState.tsx';

interface PendingJobData {
  configId: number;
  config: GameConfigData;
  generic: BenchGeneric;
  details: Array<{ key: string; value: string; category: string }>;
  playTimestamp: number;
  missing: string[];
}

interface Job {
  id: number;
  name: string;
  status: string;
  results: BenchField[];
  saved: boolean;
  saving?: boolean;
  pending?: PendingJobData;
}

const GENERIC_KEYS = new Set(['Title', 'Score', 'Difficulty', 'Level', 'Rank', 'Combo', 'Accuracy']);

function fieldMeta(label: string, cfg?: GameConfigData): { kind: 'text' | 'number' | 'boolean'; detailKey?: string; category?: string } {
  if (label === 'Score' || label === 'Combo' || label === 'Accuracy') return { kind: 'number' };
  if (GENERIC_KEYS.has(label)) return { kind: 'text' };
  if (cfg) {
    for (const [list, category] of [
      [cfg.judgments ?? [], 'Judgment'],
      [cfg.metrics ?? [], 'Metric'],
      [cfg.misc ?? [], 'Misc'],
    ] as const) {
      const f = list.find((item) => item.label === label);
      if (f) return { kind: f.type === 'boolean' ? 'boolean' : f.type === 'text' ? 'text' : 'number', detailKey: f.key, category };
    }
  }
  return { kind: 'text' };
}

function ScreenshotPreview({ file }: { file: File }) {
  const preview = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (preview.current) preview.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={preview} alt={file.name} className="screenshot-preview" />;
}

// Web replacement for NotificationService live-capture: bulk screenshot import.
// Every box the game config defines is OCR'd; the score saves automatically
// only when all required metrics read successfully, else it waits for review.
export default function ImportPage() {
  const configs = useLiveQuery(() => listConfigs(), []);
  const [configId, setConfigId] = useState<number | ''>('');
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [engine, setEngine] = useState<'tesseract' | 'paddle'>('tesseract');
  const [paddleLang, setPaddleLang] = useState('ch');
  const [reviewBeforeSave, setReviewBeforeSave] = useState(false);
  const [editField, setEditField] = useState<{ jobId: number; index: number; label: string; value: string; kind: 'text' | 'number' | 'boolean' } | null>(null);
  const [editErr, setEditErr] = useState('');
  const editDialogRef = useRef<HTMLDialogElement>(null);
  // Screenshots arriving via clipboard paste (Print Screen -> Ctrl+V).
  const [staged, setStaged] = useState<Array<{ id: number; file: File }>>([]);
  const [pasteMsg, setPasteMsg] = useState('');
  const nextId = useRef(1);
  const activeRun = useRef<AbortController | null>(null);
  const pendingSaves = useRef(new Set<number>());
  const mounted = useRef(false);

  function stageFiles(files: File[]) {
    const entries = files.map((file) => ({ id: nextId.current++, file }));
    setStaged((prev) => [...prev, ...entries]);
  }

  function removeStaged(id: number) {
    setStaged((prev) => prev.filter((s) => s.id !== id));
  }

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = subscribePastedFiles(({ files }) => stageFiles(files));
    return () => {
      unsubscribe();
      mounted.current = false;
      activeRun.current?.abort();
    };
  }, []);

  async function pasteFromClipboard() {
    try {
      const nav = navigator as Navigator & { clipboard?: { read?: () => Promise<ClipboardItem[]> } };
      if (!nav.clipboard?.read) {
        setPasteMsg('Use your keyboard’s paste shortcut instead.');
        return;
      }
      const items = await nav.clipboard.read();
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (!type) continue;
        const blob = await item.getType(type);
        files.push(new File([blob], `pasted-${Date.now()}.png`, { type }));
      }
      if (!mounted.current) return;
      if (files.length === 0) {
        setPasteMsg('No image in the clipboard.');
        return;
      }
      stageFiles(files);
      setPasteMsg('');
    } catch {
      if (mounted.current) setPasteMsg('Clipboard blocked. Try your keyboard’s paste shortcut.');
    }
  }

  function patchJob(id: number, patch: Partial<Job>) {
    setJobs((js) => js.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }

  async function runOcr(files: FileList | File[]) {
    const list = [...files];
    const row = configs?.find((c) => c.id === configId);
    if (activeRun.current || !row || row.id == null || list.length === 0) return;
    const cid = row.id;
    const run = new AbortController();
    activeRun.current = run;
    setBusy(true);
    setPasteMsg('');
    const queued = list.map((file) => ({ id: nextId.current++, file }));
    setJobs((prev) => [
      ...queued.map(({ id, file }) => ({
        id,
        name: `${file.name} · ${row.gameName}`,
        status: 'queued',
        results: [],
        saved: false,
      })),
      ...prev,
    ]);

    try {
      const cfg: GameConfigData = parseGameConfig(row.configData);
      const candidates = await getMatchCandidates(cid);
      for (const { id, file: f } of queued) {
        if (run.signal.aborted) break;
        const base = f.name.replace(/\.[^.]+$/, '');
        try {
          patchJob(id, { status: 'decoding…' });
          const img = await loadImage(f);
          if (run.signal.aborted) break;
          const bench = await readConfigBoxes(img, cfg, {
            fallbackTitle: base,
            candidates,
            engine: { type: engine, lang: paddleLang },
            onStep: (label, done, total) => {
              if (!run.signal.aborted) patchJob(id, { status: `reading ${label}… (${done}/${total})` });
            },
          });
          if (run.signal.aborted) break;
          const g = bench.generic;
          const shouldPause = reviewBeforeSave || bench.missing.length > 0;
          const playTimestamp = await getImagePlayTimestamp(f);
          if (shouldPause) {
            patchJob(id, {
              status: bench.missing.length > 0
                ? `Needs review · Missing: ${bench.missing.join(', ')}`
                : 'Ready to review — click any field to edit',
              results: bench.fields,
              saved: false,
              pending: {
                configId: cid,
                config: cfg,
                generic: { ...g },
                details: bench.details.map((d) => ({ ...d })),
                playTimestamp,
                missing: [...bench.missing],
              },
            });
            continue;
          }
          const saved = await saveFullScoreForActiveConfig({
            configId: cid,
            songTitle: g.title,
            difficultyName: g.difficultyName,
            difficultyVal: g.difficultyVal,
            difficultySortValue: g.difficultySortValue,
            totalScore: g.totalScore,
            maxCombo: g.maxCombo,
            accuracy: g.accuracy,
            playRank: g.playRank,
            playTimestamp,
            details: bench.details,
          });
          patchJob(id, {
            status: saved.duplicate ? 'duplicate — already in library' : `saved ✓ ${g.accuracy.toFixed(2)}%`,
            results: bench.fields,
            saved: true,
          });
        } catch (e) {
          if (run.signal.aborted) break;
          logError('ocr import', e, { file: f.name, configId: cid });
          patchJob(id, { status: `error: ${errorMessage(e)}`, saved: false });
        }
      }
    } catch (e) {
      if (!run.signal.aborted) {
        logError('prepare OCR import', e, { configId: cid });
        for (const { id } of queued) patchJob(id, { status: `Could not start: ${errorMessage(e)}` });
      }
    } finally {
      activeRun.current = null;
      if (!run.signal.aborted) setBusy(false);
    }
  }

  async function savePending(job: Job) {
    if (!job.pending || pendingSaves.current.has(job.id)) return;
    const p = job.pending;
    pendingSaves.current.add(job.id);
    patchJob(job.id, { saving: true });
    try {
      const saved = await saveFullScoreForActiveConfig({
        configId: p.configId,
        songTitle: p.generic.title,
        difficultyName: p.generic.difficultyName,
        difficultyVal: p.generic.difficultyVal,
        difficultySortValue: p.generic.difficultySortValue,
        totalScore: p.generic.totalScore,
        maxCombo: p.generic.maxCombo,
        accuracy: p.generic.accuracy,
        playRank: p.generic.playRank,
        playTimestamp: p.playTimestamp,
        details: p.details,
      });
      patchJob(job.id, {
        status: saved.duplicate
          ? 'duplicate — already in library'
          : p.missing.length > 0
            ? `saved ✓ (partial: ${p.missing.join(', ')})`
            : `saved ✓ ${p.generic.accuracy.toFixed(2)}%`,
        saved: true,
        pending: undefined,
      });
    } catch (e) {
      logError('save partial OCR result', e, { configId: p.configId });
      patchJob(job.id, { status: `Could not save: ${errorMessage(e)}` });
    } finally {
      pendingSaves.current.delete(job.id);
      patchJob(job.id, { saving: false });
    }
  }

  function openFieldEditor(job: Job, index: number) {
    if (job.saved || !job.pending) return;
    const field = job.results[index];
    if (!field) return;
    const meta = fieldMeta(field.label, job.pending.config);
    let initial = field.value;
    if (field.label === 'Title') initial = job.pending.generic.title;
    else if (field.label === 'Difficulty') initial = job.pending.generic.difficultyName;
    else if (field.label === 'Level') initial = job.pending.generic.difficultyVal;
    else if (field.label === 'Rank') initial = job.pending.generic.playRank;
    else if (field.label === 'Score') initial = String(job.pending.generic.totalScore);
    else if (field.label === 'Combo') initial = String(job.pending.generic.maxCombo);
    else if (field.label === 'Accuracy') initial = String(job.pending.generic.accuracy);
    else if (meta.detailKey) {
      const existing = job.pending.details.find((d) => d.key === meta.detailKey);
      if (existing) initial = existing.value;
      else if (meta.kind === 'boolean') initial = 'false';
      else initial = '';
    }
    setEditField({ jobId: job.id, index, label: field.label, value: initial, kind: meta.kind });
    setEditErr('');
    requestAnimationFrame(() => editDialogRef.current?.showModal());
  }

  function applyFieldEdit() {
    if (!editField) return;
    const job = jobs.find((j) => j.id === editField.jobId);
    if (!job?.pending) {
      editDialogRef.current?.close();
      setEditField(null);
      return;
    }
    const p = job.pending;
    const meta = fieldMeta(editField.label, p.config);
    const val = editField.value.trim();

    if (editField.label === 'Score' || editField.label === 'Combo') {
      const cleaned = val.replace(/,/g, '');
      const n = Number(cleaned);
      if (!cleaned || !Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
        setEditErr(`Enter a non-negative whole number for ${editField.label}.`);
        return;
      }
    } else if (editField.label === 'Accuracy') {
      const cleaned = val.replace(/%/g, '');
      const n = Number(cleaned);
      if (!cleaned || !Number.isFinite(n) || n < 0 || n > 100) {
        setEditErr('Enter an accuracy between 0 and 100.');
        return;
      }
    } else if (meta.detailKey && meta.kind === 'number' && val !== '') {
      const cleaned = val.replace(/,/g, '');
      const n = Number(cleaned);
      if (!Number.isFinite(n)) {
        setEditErr(`Enter a valid number for ${editField.label}.`);
        return;
      }
      if (meta.category === 'Judgment' && (n < 0 || !Number.isInteger(n))) {
        setEditErr(`Enter a non-negative whole number for ${editField.label}.`);
        return;
      }
    }

    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== editField.jobId || !j.pending) return j;
        const pj = j.pending;
        const g: BenchGeneric = { ...pj.generic };
        let details = pj.details.map((d) => ({ ...d }));
        const m = fieldMeta(editField.label, pj.config);
        let display = val || '—';

        if (editField.label === 'Title') g.title = val;
        else if (editField.label === 'Difficulty') g.difficultyName = val;
        else if (editField.label === 'Level') {
          g.difficultyVal = val;
          g.difficultySortValue = parseDifficultySort(val);
        } else if (editField.label === 'Rank') g.playRank = val;
        else if (editField.label === 'Score') {
          g.totalScore = Math.trunc(Number(val.replace(/,/g, '')));
          display = String(g.totalScore);
        } else if (editField.label === 'Combo') {
          g.maxCombo = Math.trunc(Number(val.replace(/,/g, '')));
          display = `${g.maxCombo}`;
        } else if (editField.label === 'Accuracy') {
          g.accuracy = Number(val.replace(/%/g, ''));
          display = `${g.accuracy}`;
        } else if (m.detailKey && m.category) {
          const idx = details.findIndex((d) => d.key === m.detailKey);
          const stored = m.kind === 'boolean' ? (val === 'true' ? 'true' : 'false') : val;
          if (idx >= 0) details[idx] = { ...details[idx], value: stored };
          else details = [...details, { key: m.detailKey, value: stored, category: m.category }];
          display = m.kind === 'boolean' ? (stored === 'true' ? 'Detected' : 'Not detected') : stored || '—';
        }

        let results = j.results.map((r, i) =>
          i === editField.index ? { ...r, value: display, ok: true, auto: false, guessedFrom: undefined } : r,
        );

        // Recompute derived accuracy / combo when a judgment value is edited.
        if (m.category === 'Judgment') {
          const jVals: Record<string, number> = {};
          for (const d of details) {
            if (d.category === 'Judgment') {
              const num = Number(d.value.replace(/,/g, ''));
              if (Number.isFinite(num)) jVals[d.key] = num;
            }
          }
          if (!pj.config.useAccuracyOcr) {
            const nextAcc = calculateAccuracy(jVals, pj.config);
            if (Number.isFinite(nextAcc)) {
              g.accuracy = nextAcc;
              results = results.map((r) => (r.label === 'Accuracy' ? { ...r, value: `${nextAcc.toFixed(2)}%`, ok: true } : r));
            }
          }
          if (!pj.config.comboRect) {
            const nextCombo = universalCombo(pj.config, jVals);
            if (Number.isFinite(nextCombo)) {
              g.maxCombo = nextCombo;
              results = results.map((r) => (r.label === 'Combo' ? { ...r, value: String(nextCombo), ok: true } : r));
            }
          }
        }

        const missing = pj.missing.filter((ms) => ms !== editField.label);
        return {
          ...j,
          results,
          status: missing.length > 0 ? `Missing: ${missing.join(', ')}` : 'Ready to save',
          pending: { ...pj, generic: g, details, missing },
        };
      }),
    );
    editDialogRef.current?.close();
    setEditField(null);
    setEditErr('');
  }

  async function saveAllReady() {
    const ready = jobs.filter((j) => !j.saved && !j.saving && j.pending && j.pending.missing.length === 0);
    for (const job of ready) await savePending(job);
  }

  const canImport = !busy && configs?.some((c) => c.id === configId);

  return (
    <div style={{ maxWidth: 720 }}>
      <h1 className="page-title">Import screenshots</h1>
      <div className="card">
        <div className="import-picker">
          <select
            className="input"
            disabled={busy}
            value={configId}
            onChange={(e) => setConfigId(e.target.value === '' ? '' : Number(e.target.value))}
            aria-label="Game config"
          >
            <option value="">Choose a game…</option>
            {(configs ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.gameName} (v{c.configVersion})
              </option>
            ))}
          </select>
          <FileButton
            className="btn primary"
            disabled={busy || !configs?.length}
            accept="image/*"
            multiple
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (canImport && staged.length === 0) void runOcr(files);
              else stageFiles(files);
            }}
          >
            <MaterialIcon name="photo_library" />Choose screenshots
          </FileButton>
          <div className="row">
            <button className="btn" onClick={pasteFromClipboard}>
              <MaterialIcon name="upload" />Paste screenshot
            </button>
            <Link className="btn" to="/manual">
              <MaterialIcon name="edit" />Enter manually
            </Link>
          </div>
        </div>
        {configs?.length === 0 && (
          <OopsieState
            compact
            message="No game configs yet."
            actions={
              <Link className="btn primary" to="/configs">
                <MaterialIcon name="games" />Add a game
              </Link>
            }
          />
        )}
        {canImport && !reviewBeforeSave && <p className="muted">Complete reads save automatically.</p>}
        {busy && (
          <p className="muted" role="status">
            Reading screenshots… Leaving this page stops the batch.
          </p>
        )}
        <fieldset className="engine-options" disabled={busy}>
          <legend>OCR engine</legend>
          <div className="row">
            <label>
              <input
                type="radio"
                name="ocr-engine"
                checked={engine === 'tesseract'}
                onChange={() => setEngine('tesseract')}
              />
              Tesseract
            </label>
            <label>
              <input
                type="radio"
                name="ocr-engine"
                checked={engine === 'paddle'}
                onChange={() => setEngine('paddle')}
              />
              PaddleOCR (beta)
            </label>
          </div>
          <label style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={reviewBeforeSave}
              onChange={(e) => setReviewBeforeSave(e.target.checked)}
            />
            Review & edit fields before saving (great for batch imports)
          </label>
        </fieldset>
        {engine === 'paddle' && (
          <div className="row" style={{ marginTop: 8 }}>
            <select
              className="input"
              disabled={busy}
              style={{ maxWidth: 200 }}
              value={paddleLang}
              onChange={(e) => setPaddleLang(e.target.value)}
              aria-label="PaddleOCR language"
            >
              <option value="ch">Chinese + English</option>
              <option value="japan">Japanese</option>
              <option value="en">English</option>
            </select>
          </div>
        )}
        {pasteMsg && (
          <p className="muted" role="status">
            {pasteMsg}
          </p>
        )}
        {staged.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div className="row" style={{ gap: 8 }}>
              {staged.map((s) => (
                <span key={s.id} style={{ position: 'relative', display: 'inline-block' }}>
                  <ScreenshotPreview file={s.file} />
                  <button
                    className="icon-btn"
                    title="Remove"
                    aria-label={`Remove ${s.file.name}`}
                    onClick={() => removeStaged(s.id)}
                    style={{
                      position: 'absolute',
                      top: -10,
                      right: -10,
                      background: 'var(--bg)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button
                className="btn primary"
                disabled={!canImport}
                onClick={() => {
                  const files = staged.map((s) => s.file);
                  const ids = new Set(staged.map(({ id }) => id));
                  setStaged((prev) => prev.filter(({ id }) => !ids.has(id)));
                  void runOcr(files);
                }}
              >
                Import selected ({staged.length})
              </button>
            </div>
          </div>
        )}
        {jobs.filter((j) => !j.saved && j.pending && j.pending.missing.length === 0).length > 1 && (
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" disabled={busy} onClick={() => void saveAllReady()}>
              <MaterialIcon name="save" size={16} />
              <span>Save all ready ({jobs.filter((j) => !j.saved && j.pending && j.pending.missing.length === 0).length})</span>
            </button>
          </div>
        )}
        {jobs.map((j) => (
          <div key={j.id} style={{ marginTop: 8 }}>
            <div className="board-row">
              <span className="mini">{j.name}</span>
              <span className="mini-sub" style={{ marginLeft: 'auto' }}>
                {j.status}
              </span>
            </div>
            {!j.saved && j.pending && (
              <div className="row" style={{ marginTop: 6 }}>
                <button className="btn primary" disabled={j.saving} onClick={() => savePending(j)}>
                  <MaterialIcon name="save" size={16} />
                  <span>{j.pending.missing.length > 0 ? 'Save partial score' : 'Save score'}</span>
                </button>
              </div>
            )}
            {j.results.length > 0 && (
              <div className="row" style={{ gap: 6, marginTop: 4 }}>
                {j.results.map((r, i) =>
                  !j.saved && j.pending ? (
                    <button
                      type="button"
                      key={`${r.label}-${i}`}
                      className="more-link"
                      title={`Click to edit ${r.label}`}
                      onClick={() => openFieldEditor(j, i)}
                      style={{ padding: '3px 8px', opacity: r.ok ? 1 : 0.8, borderColor: r.ok ? undefined : 'var(--danger)' }}
                    >
                      {r.label}: {r.guessedFrom ? `≈${r.value}` : r.value} {r.ok ? '✓' : '✗'}
                      {r.auto ? ' (auto)' : ''}
                    </button>
                  ) : (
                    <span
                      key={`${r.label}-${i}`}
                      className="mini-sub"
                      title={r.guessedFrom ? `raw: "${r.raw}"` : r.auto ? 'Automatic (no box / derived)' : undefined}
                      style={{
                        border: '1px solid var(--line)',
                        borderRadius: 6,
                        padding: '2px 8px',
                        opacity: r.ok ? 1 : 0.75,
                      }}
                    >
                      {r.label}: {r.guessedFrom ? `≈${r.value}` : r.value} {r.ok ? '✓' : '✗'}
                      {r.auto ? ' (auto)' : ''}
                    </span>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <dialog
        ref={editDialogRef}
        className="ritsu"
        aria-label={editField ? `Edit ${editField.label}` : 'Edit field'}
        onCancel={(e) => {
          e.preventDefault();
          editDialogRef.current?.close();
          setEditField(null);
        }}
      >
        {editField && (
          <>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Edit {editField.label}</h2>
              <button
                className="icon-btn"
                aria-label="Close"
                onClick={() => {
                  editDialogRef.current?.close();
                  setEditField(null);
                }}
              >
                <MaterialIcon name="close" />
              </button>
            </div>
            {editField.kind === 'boolean' ? (
              <select
                className="input"
                value={editField.value === 'true' ? 'true' : 'false'}
                onChange={(e) => setEditField({ ...editField, value: e.target.value })}
                style={{ marginBottom: 12 }}
              >
                <option value="true">Detected (true)</option>
                <option value="false">Not detected (false)</option>
              </select>
            ) : (
              <input
                className="input"
                autoFocus
                type={editField.kind === 'number' ? 'text' : 'text'}
                inputMode={editField.kind === 'number' ? 'decimal' : undefined}
                value={editField.value}
                onChange={(e) => {
                  setEditField({ ...editField, value: e.target.value });
                  if (editErr) setEditErr('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyFieldEdit();
                }}
                style={{ marginBottom: 12 }}
              />
            )}
            {editErr && <p style={{ color: 'var(--danger)', fontSize: 12, margin: '0 0 10px' }}>{editErr}</p>}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                className="btn"
                onClick={() => {
                  editDialogRef.current?.close();
                  setEditField(null);
                }}
              >
                Cancel
              </button>
              <button className="btn primary" onClick={applyFieldEdit}>
                <MaterialIcon name="save" size={16} />
                <span>Apply</span>
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
