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
import { errorMessage, logError } from '../lib/errors.ts';
import { subscribePastedFiles } from '../lib/pasteBus.ts';
import { FileButton } from '../components/FileButton.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { OopsieState } from '../components/OopsieState.tsx';

interface Job {
  id: number;
  name: string;
  status: string;
  results: BenchField[];
  saved: boolean;
  saving?: boolean;
  /** Set when the core trio (title/score/accuracy) read fine but other metrics failed. */
  pending?: {
    configId: number;
    generic: BenchGeneric;
    details: Array<{ key: string; value: string; category: string }>;
    playTimestamp: number;
    missing: string[];
  };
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
          if (bench.missing.length > 0) {
            // Core trio present but something else failed: ask, don't silently drop.
            const entryOk = (label: string) => bench.fields.some((r) => r.label === label && r.ok);
            const coreComplete = entryOk('Title') && entryOk('Score') && entryOk('Accuracy');
            patchJob(id, {
              status: coreComplete
                ? `Missing: ${bench.missing.join(', ')}`
                : `Manual entry needed. Missing: ${bench.missing.join(', ')}`,
              results: bench.fields,
              saved: false,
              pending: coreComplete
                ? {
                    configId: cid,
                    generic: g,
                    details: bench.details,
                    playTimestamp: f.lastModified || Date.now(),
                    missing: [...bench.missing],
                  }
                : undefined,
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
            playTimestamp: f.lastModified || Date.now(),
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
        status: saved.duplicate ? 'duplicate — already in library' : `saved ✓ (partial: ${p.missing.join(', ')})`,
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
        {canImport && <p className="muted">Complete reads save automatically.</p>}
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
                      background: '#081625',
                      border: '1px solid #E6F3F4',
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
                  Save partial score
                </button>
              </div>
            )}
            {j.results.length > 0 && (
              <div className="row" style={{ gap: 6, marginTop: 4 }}>
                {j.results.map((r, i) => (
                  <span
                    key={`${r.label}-${i}`}
                    className="mini-sub"
                    title={r.guessedFrom ? `raw: "${r.raw}"` : r.auto ? 'Automatic (no box / derived)' : undefined}
                    style={{
                      border: '1px solid #13304f',
                      borderRadius: 6,
                      padding: '2px 8px',
                      opacity: r.ok ? 1 : 0.75,
                    }}
                  >
                    {r.label}: {r.guessedFrom ? `≈${r.value}` : r.value} {r.ok ? '✓' : '✗'}
                    {r.auto ? ' (auto)' : ''}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
