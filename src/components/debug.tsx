import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { clearAllData, db, deleteScore, downloadFile, repairScores, restoreConfig } from '../lib/db/dexie.ts';
import { loadImage, readConfigBoxes, getMatchCandidates, type BenchResult } from '../lib/ocr/bench.ts';
import { parseGameConfig } from '../lib/config/types.ts';
import { FileButton } from './FileButton.tsx';

/** OCR test bench: image + config in, per-value output out. Engine toggle A/Bs Tesseract vs PaddleOCR. */
export function OcrBench() {
  const configs = useLiveQuery(() => db.game_configs.filter((c) => c.deletedAt == null).toArray(), []);
  const runIdRef = useRef(0);
  const [configId, setConfigId] = useState<number | ''>('');
  const [engine, setEngine] = useState<'tesseract' | 'paddle'>('tesseract');
  const [paddleLang, setPaddleLang] = useState('ch');
  const [imgUrl, setImgUrl] = useState<string | null>(null);
  const [result, setResult] = useState<BenchResult | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    return () => {
      if (imgUrl) URL.revokeObjectURL(imgUrl);
    };
  }, [imgUrl]);

  async function onFile(f: File) {
    if (configId === '') {
      setStatus('Pick a game config first.');
      return;
    }
    const runId = ++runIdRef.current;
    const row = await db.game_configs.get(Number(configId));
    if (!row || runId !== runIdRef.current) return;
    try {
      const cfg = parseGameConfig(row.configData);
      const img = await loadImage(f);
      if (runId !== runIdRef.current) return;
      if (imgUrl) URL.revokeObjectURL(imgUrl);
      // Fresh preview URL (loadImage revokes its own copy after decode).
      setImgUrl(URL.createObjectURL(f));
      setResult(null);
      setStatus(engine === 'paddle' ? 'loading PaddleOCR models (first run downloads them)…' : 'reading…');
      const candidates = await getMatchCandidates(Number(configId));
      if (runId !== runIdRef.current) return;
      const r = await readConfigBoxes(img, cfg, {
        fallbackTitle: f.name.replace(/\.[^.]+$/, ''),
        candidates,
        engine: { type: engine, lang: paddleLang },
        onStep: (label, done, total) => {
          if (runId === runIdRef.current) setStatus(`reading ${label}… (${done}/${total})`);
        },
      });
      if (runId !== runIdRef.current) return;
      setResult(r);
      setStatus(
        r.missing.length > 0
          ? `missing: ${r.missing.join(', ')} — adjust boxes in BoxEditor or fix in manual entry`
          : `all ${r.fields.length} boxes read ✓ — no missing required fields`,
      );
    } catch (e) {
      if (runId !== runIdRef.current) return;
      setStatus(`error: ${(e as Error).message}`);
    }
  }

  return (
    <div className="card">
      <h2>OCR test bench</h2>
      <div className="row" style={{ marginBottom: 12 }}>
        <select className="input" style={{ maxWidth: 280 }} value={configId} onChange={(e) => setConfigId(e.target.value === '' ? '' : Number(e.target.value))} aria-label="Game config">
          <option value="">Select game config…</option>
          {(configs ?? []).map((c) => <option key={c.id} value={c.id}>{c.gameName} (v{c.configVersion})</option>)}
        </select>
        <FileButton className="btn primary" accept="image/*" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}>Choose image</FileButton>
      </div>
      <div className="row" style={{ marginBottom: 12 }}>
        <button
          className="more-link"
          style={engine === 'tesseract' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
          onClick={() => setEngine('tesseract')}
        >
          Tesseract
        </button>
        <button
          className="more-link"
          style={engine === 'paddle' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
          onClick={() => setEngine('paddle')}
        >
          PaddleOCR (pilot)
        </button>
        {engine === 'paddle' && (
          <select className="input" style={{ maxWidth: 150 }} value={paddleLang} onChange={(e) => setPaddleLang(e.target.value)} aria-label="PaddleOCR language">
            <option value="ch">ch (CN+EN)</option>
            <option value="japan">japan</option>
            <option value="en">en</option>
          </select>
        )}
      </div>
        {imgUrl && <img src={imgUrl} alt="bench input" style={{ maxWidth: '100%', borderRadius: 8, marginBottom: 12 }} />}
        {status && <p className="muted" role="status">{status}</p>}
      {result && (
        <table className="data">
          <thead>
            <tr><th>Value</th><th>Box (x,y,w,h)</th><th>Raw OCR</th><th>Result</th><th /></tr>
          </thead>
          <tbody>
            {result.fields.map((fl, i) => (
              <tr key={`${fl.label}-${i}`}>
                <td>{fl.label}{fl.auto ? ' (auto)' : ''}</td>
                <td><kbd>{fl.box}</kbd></td>
                <td>{fl.raw === '' ? <span className="muted">—</span> : <kbd>{fl.raw}</kbd>}</td>
                <td>
                  {fl.guessedFrom ? `≈${fl.value} ` : fl.value}
                  {fl.guessedFrom && <span className="muted">from "{fl.guessedFrom}"</span>}
                </td>
                <td>{fl.ok ? '✓' : '✗'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** Database inspector: raw access to everything stored on the device. */
export function DbViewer() {
  const configs = useLiveQuery(() => db.game_configs.toArray(), []);
  // P-08: counts come from indexed count(), and the tables render bounded rows
  // instead of materializing every score/detail on mount. Full exports still
  // read everything, but only when the user asks for them.
  const counts = useLiveQuery(
    async () => ({
      scores: await db.generic_scores.count(),
      details: await db.score_details.count(),
    }),
    [],
  );
  const scores = useLiveQuery(() => db.generic_scores.orderBy('playTimestamp').reverse().limit(100).toArray(), []);
  const details = useLiveQuery(() => db.score_details.limit(200).toArray(), []);
  const [tab, setTab] = useState<'configs' | 'scores' | 'details'>('configs');
  const [msg, setMsg] = useState('');

  const gameOf = (configId: number) => configs?.find((c) => c.id === configId)?.gameName ?? `#${configId}`;
  const shownScores = scores ?? [];
  const shownDetails = details ?? [];

  return (
    <div className="card">
      <h2>Database</h2>
      <p className="muted">
        User database, stored in this browser: game_configs ({configs?.length ?? 0}) ·
        generic_scores ({counts?.scores ?? 0}) · score_details ({counts?.details ?? 0}).
      </p>
      <div className="row" style={{ marginBottom: 8 }}>
        {(['configs', 'scores', 'details'] as const).map((t) => (
          <button
            key={t}
            className="more-link"
            style={tab === t ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
        <span style={{ flex: 1 }} />
        <button
          className="btn"
          title="Fix non-numeric scores (NaN/blank numbers break graphs)"
          onClick={async () => {
            const r = await repairScores();
            setMsg(
              `Checked ${r.checked} scores, fixed ${r.fixed}.` +
                (r.notes.length > 0 ? ` ${r.notes.join('; ')}${r.fixed > r.notes.length ? '…' : ''}` : ''),
            );
          }}
        >
          Scan & repair
        </button>
        {tab === 'configs' && (
          <>
            <button
              className="btn"
              onClick={() => {
                const safe = (configs ?? []).map(({ displayIcon, ...rest }) => ({
                  ...rest,
                  hasDisplayIcon: displayIcon != null,
                }));
                downloadFile(`ritsu-configs-${Date.now()}.json`, JSON.stringify(safe, null, 2));
              }}
            >
              Export
            </button>
            <button className="btn" onClick={async () => { if (confirm('Delete ALL game configs (including soft-deleted)? Scores will lose their game names.')) { await db.game_configs.clear(); setMsg('Configs cleared.'); } }}>Clear</button>
          </>
        )}
        {tab === 'scores' && (
          <>
            <button className="btn" onClick={async () => downloadFile(`ritsu-scores-${Date.now()}.json`, JSON.stringify(await db.generic_scores.toArray(), null, 2))}>Export</button>
            <button className="btn" onClick={async () => { if (confirm('Delete ALL scores and details?')) { await clearAllData(); setMsg('Scores cleared.'); } }}>Clear</button>
          </>
        )}
        {tab === 'details' && (
          <>
            <button className="btn" onClick={async () => downloadFile(`ritsu-details-${Date.now()}.json`, JSON.stringify(await db.score_details.toArray(), null, 2))}>Export</button>
            <button className="btn" onClick={async () => { if (confirm('Delete ALL score details? Scores will keep only generic columns.')) { await db.score_details.clear(); setMsg('Details cleared.'); } }}>Clear</button>
          </>
        )}
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}
      {tab === 'configs' && (
        <div className="table-scroll">
        <table className="data">
          <thead><tr><th>ID</th><th>Game</th><th>Ver</th><th>Status</th><th>Config JSON</th><th /></tr></thead>
          <tbody>
            {(configs ?? []).map((c) => (
              <tr key={c.id}>
                <td>{c.id}</td>
                <td>{c.gameName}</td>
                <td>{c.configVersion}</td>
                <td>{c.deletedAt != null ? 'Deleted' : 'Active'}</td>
                <td><span className="mini-sub">{c.configData.slice(0, 80)}{c.configData.length > 80 ? '…' : ''}</span></td>
                <td className="row" style={{ gap: 6 }}>
                  {c.deletedAt != null && c.id != null && (
                    <button className="more-link" onClick={() => void restoreConfig(c.id!)}>Restore</button>
                  )}
                  <button
                    className="more-link"
                    onClick={() => {
                      if (c.id != null && confirm(`Permanently delete config "${c.gameName}"?`)) {
                        void db.game_configs.delete(c.id);
                      }
                    }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {tab === 'scores' && (
        <>
          <div className="table-scroll">
          <table className="data">
            <thead><tr><th>ID</th><th>Game</th><th>Song</th><th>Diff</th><th>Score</th><th>Acc</th><th>Rank</th><th>Played</th><th /></tr></thead>
            <tbody>
              {shownScores.map((s) => (
                <tr key={s.id}>
                  <td>{s.id}</td>
                  <td>{gameOf(s.configId)}</td>
                  <td>{s.songTitle}</td>
                  <td>{s.difficultyName} {s.difficultyVal}</td>
                  <td>{s.totalScore.toLocaleString()}</td>
                  <td>{s.accuracy.toFixed(2)}%</td>
                  <td>{s.playRank}</td>
                  <td>{new Date(s.playTimestamp).toLocaleString()}</td>
                  <td><button className="more-link" onClick={() => s.id != null && deleteScore(s.id)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {(counts?.scores ?? 0) > 100 && <p className="muted">Showing first 100 of {counts?.scores}.</p>}
        </>
      )}
      {tab === 'details' && (
        <>
          <div className="table-scroll">
          <table className="data">
            <thead><tr><th>ID</th><th>Score</th><th>Key</th><th>Value</th><th>Category</th><th /></tr></thead>
            <tbody>
              {shownDetails.map((d) => (
                <tr key={d.detailId}>
                  <td>{d.detailId}</td>
                  <td>{d.scoreId}</td>
                  <td><kbd>{d.key}</kbd></td>
                  <td>{d.value}</td>
                  <td>{d.category}</td>
                  <td><button className="more-link" onClick={() => d.detailId != null && db.score_details.delete(d.detailId)}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {(counts?.details ?? 0) > 200 && <p className="muted">Showing first 200 of {counts?.details}.</p>}
        </>
      )}
    </div>
  );
}
