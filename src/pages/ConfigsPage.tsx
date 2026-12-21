import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, listConfigs, listDeletedConfigs, setGameIcon, softDeleteConfig, restoreConfig, countScoresForConfig, upsertConfig, updateConfigDetails, downloadFile, type GameConfigRow } from '../lib/db/dexie.ts';
import { formatConfigIssues, parseGameConfig, validateGameConfigJson, validateGameConfigObject, type ConfigField, type ConfigFieldType } from '../lib/config/types.ts';
import { canConfirmDelete, configDeleteImpact } from '../lib/config/deleteImpact.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import { GameIcon, fileToIconBlob } from '../components/gameIcon.tsx';
import { FileButton } from '../components/FileButton.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { OopsieState } from '../components/OopsieState.tsx';

export default function ConfigsPage() {
  const configs = useLiveQuery(() => listConfigs(), []);
  const deletedConfigs = useLiveQuery(() => listDeletedConfigs(), []);
  const [msg, setMsg] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newVersion, setNewVersion] = useState('1');
  const [newUseRankOcr, setNewUseRankOcr] = useState(true);
  const [newUseAccuracyOcr, setNewUseAccuracyOcr] = useState(false);
  const [addErr, setAddErr] = useState('');

  const [editTarget, setEditTarget] = useState<GameConfigRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editVersion, setEditVersion] = useState('1');
  const [editUseRankOcr, setEditUseRankOcr] = useState(true);
  const [editUseAccuracyOcr, setEditUseAccuracyOcr] = useState(false);
  const [editMisc, setEditMisc] = useState<ConfigField[]>([]);
  const [newMiscKey, setNewMiscKey] = useState('');
  const [newMiscLabel, setNewMiscLabel] = useState('');
  const [newMiscType, setNewMiscType] = useState<ConfigFieldType>('boolean');
  const [editJson, setEditJson] = useState('');
  const [editIcon, setEditIcon] = useState<Blob | null>(null);
  const [editIconDirty, setEditIconDirty] = useState(false);
  const [editErr, setEditErr] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<GameConfigRow | null>(null);
  const [deleteInput, setDeleteInput] = useState('');
  const [deleteCount, setDeleteCount] = useState<number | null>(null);
  const [lastDeleted, setLastDeleted] = useState<{ id: number; name: string; count: number } | null>(null);

  async function askDelete(c: GameConfigRow) {
    if (c.id == null) return;
    setDeleteTarget(c);
    setDeleteInput('');
    setDeleteCount(null);
    setDeleteCount(await countScoresForConfig(c.id));
  }

  async function confirmDelete() {
    if (!deleteTarget?.id) return;
    try {
      const count = await softDeleteConfig(deleteTarget.id);
      setLastDeleted({ id: deleteTarget.id, name: deleteTarget.gameName, count });
      setMsg('');
      setDeleteTarget(null);
      setDeleteInput('');
    } catch (e) {
      logError('config delete', e, { configId: deleteTarget.id });
      setMsg(`Delete failed: ${errorMessage(e)}`);
    }
  }

  async function undoDelete(id: number, name: string) {
    try {
      const count = await restoreConfig(id);
      setLastDeleted(null);
      setMsg(`Restored ${name} and ${count} score link${count === 1 ? '' : 's'}.`);
    } catch (e) {
      logError('config restore', e, { configId: id });
      setMsg(`Restore failed: ${errorMessage(e)}`);
    }
  }

  async function submitAdd() {
    const clean = newName.trim();
    if (!clean) {
      setAddErr('Give the game a name.');
      return;
    }
    const allKnown = [...(configs ?? []), ...(deletedConfigs ?? [])];
    if (allKnown.some((c) => c.gameName.toLowerCase() === clean.toLowerCase())) {
      setAddErr(`A config for "${clean}" already exists (check Recently deleted if hidden).`);
      return;
    }
    const ver = Number.parseInt(newVersion, 10);
    if (!Number.isFinite(ver) || ver < 1) {
      setAddErr('Version must be a positive whole number.');
      return;
    }
    const blank = {
      gameName: clean,
      configVersion: ver,
      judgments: [],
      metrics: [],
      misc: [],
      useRankOcr: newUseRankOcr,
      useAccuracyOcr: newUseAccuracyOcr,
    };
    const validated = validateGameConfigObject(blank);
    if (!validated.config) {
      setAddErr(`Config rejected: ${formatConfigIssues(validated.errors)}`);
      return;
    }
    try {
      await upsertConfig(clean, JSON.stringify(validated.config), ver);
      setNewName('');
      setNewVersion('1');
      setNewUseRankOcr(true);
      setNewUseAccuracyOcr(false);
      setAddErr('');
      setShowAdd(false);
      setMsg(`Created blank config for ${clean} — open BoxEditor to add its metrics.`);
    } catch (e) {
      logError('config add', e);
      setAddErr(`Could not create config: ${errorMessage(e)}`);
    }
  }

  function openEdit(c: GameConfigRow) {
    setEditTarget(c);
    setEditName(c.gameName);
    setEditVersion(String(c.configVersion));
    setEditIcon(c.displayIcon ?? null);
    setEditIconDirty(false);
    setNewMiscKey('');
    setNewMiscLabel('');
    setNewMiscType('boolean');
    setEditErr('');
    try {
      const parsed = parseGameConfig(c.configData);
      setEditUseRankOcr(parsed.useRankOcr ?? true);
      setEditUseAccuracyOcr(parsed.useAccuracyOcr ?? false);
      setEditMisc((parsed.misc ?? []).map((m) => ({ ...m })));
      setEditJson(JSON.stringify(JSON.parse(c.configData), null, 2));
    } catch {
      setEditUseRankOcr(true);
      setEditUseAccuracyOcr(false);
      // Keep any raw JSON misc array intact if full validation failed.
      try {
        const raw = JSON.parse(c.configData) as Record<string, unknown>;
        setEditMisc(Array.isArray(raw.misc) ? raw.misc.filter((m): m is ConfigField => Boolean(m && typeof m === 'object' && typeof (m as ConfigField).key === 'string')) : []);
      } catch {
        setEditMisc([]);
      }
      setEditJson(c.configData);
    }
  }

  function syncEditJsonPatch(patch: Record<string, unknown>) {
    try {
      const base = JSON.parse(editJson) as Record<string, unknown>;
      setEditJson(JSON.stringify({ ...base, ...patch }, null, 2));
    } catch {
      // Leave invalid user JSON untouched until fixed.
    }
  }

  function onEditJsonChange(text: string) {
    setEditJson(text);
    try {
      const obj = JSON.parse(text) as Record<string, unknown>;
      if (typeof obj.gameName === 'string') setEditName(obj.gameName);
      if (typeof obj.configVersion === 'number' && Number.isFinite(obj.configVersion)) {
        setEditVersion(String(obj.configVersion));
      }
      if (typeof obj.useRankOcr === 'boolean') setEditUseRankOcr(obj.useRankOcr);
      if (typeof obj.useAccuracyOcr === 'boolean') setEditUseAccuracyOcr(obj.useAccuracyOcr);
      if (Array.isArray(obj.misc)) {
        setEditMisc(
          obj.misc
            .filter((m): m is ConfigField => Boolean(m && typeof m === 'object' && typeof (m as ConfigField).key === 'string'))
            .map((m) => ({ ...m })),
        );
      } else if (!('misc' in obj)) {
        setEditMisc([]);
      }
    } catch {
      // Allow intermediate invalid JSON while typing.
    }
  }

  async function submitEdit() {
    if (!editTarget || editTarget.id == null) return;
    const clean = editName.trim();
    if (!clean) {
      setEditErr('Give the game a name.');
      return;
    }
    const allKnown = [...(configs ?? []), ...(deletedConfigs ?? [])];
    if (allKnown.some((c) => c.id !== editTarget.id && c.gameName.toLowerCase() === clean.toLowerCase())) {
      setEditErr(`A config for "${clean}" already exists.`);
      return;
    }
    const ver = Number.parseInt(editVersion, 10);
    if (!Number.isFinite(ver) || ver < 1) {
      setEditErr('Version must be a positive whole number.');
      return;
    }
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(editJson) as Record<string, unknown>;
    } catch (e) {
      setEditErr(`Invalid JSON: ${errorMessage(e)}`);
      return;
    }
    const updated = {
      ...parsed,
      gameName: clean,
      configVersion: ver,
      useRankOcr: editUseRankOcr,
      useAccuracyOcr: editUseAccuracyOcr,
      misc: editMisc,
    };
    const validated = validateGameConfigObject(updated);
    if (!validated.config) {
      setEditErr(`Config rejected: ${formatConfigIssues(validated.errors)}`);
      return;
    }
    try {
      await updateConfigDetails(editTarget.id, clean, JSON.stringify(validated.config), ver);
      if (editIconDirty) await setGameIcon(editTarget.id, editIcon);
      setEditTarget(null);
      setEditIconDirty(false);
      setEditErr('');
      const warns = validated.warnings.map((w) => `${w.path}: ${w.message}`);
      setMsg(`Updated ${clean} (v${ver}).` + (warns.length > 0 ? `\n${warns.join('\n')}` : ''));
    } catch (e) {
      logError('config edit', e, { configId: editTarget.id });
      setEditErr(`Could not save config: ${errorMessage(e)}`);
    }
  }

  async function importJson(text: string) {
    const result = validateGameConfigJson(text);
    if (!result.config || result.errors.length > 0) {
      setMsg(`Import failed:\n${formatConfigIssues(result.errors)}`);
      return;
    }
    try {
      const clean = result.config;
      await upsertConfig(clean.gameName, JSON.stringify(clean), clean.configVersion ?? 1);
      const notes = result.warnings.map((w) => `${w.path}: ${w.message}`);
      setMsg(`Imported ${clean.gameName}` + (notes.length > 0 ? `\n${notes.join('\n')}` : ''));
    } catch (e) {
      logError('config import', e);
      setMsg(`Import failed: ${errorMessage(e)}`);
    }
  }

  return (
    <div style={{ maxWidth: 720 }}>
      <div className="row score-heading" style={{ marginBottom: 16 }}>
        <h1 className="page-title">Game configs</h1>
        <div className="row">
          <button className="btn primary" onClick={() => { setAddErr(''); setShowAdd(true); }}>
            <MaterialIcon name="add" size={16} />
            <span>Add config</span>
          </button>
          <FileButton accept=".json" onChange={(e) => e.target.files?.[0]?.text().then(importJson)}>
            <MaterialIcon name="download" size={16} />
            <span>Import JSON</span>
          </FileButton>
        </div>
      </div>
      {msg && <p className="muted" role="status" style={{ whiteSpace: 'pre-line' }}>{msg}</p>}
      {lastDeleted && (
        <p className="muted">
          Deleted {lastDeleted.name}; {lastDeleted.count} score{lastDeleted.count === 1 ? '' : 's'} unlinked.{' '}
          <button className="btn" onClick={() => undoDelete(lastDeleted.id, lastDeleted.name)}>Undo</button>
        </p>
      )}
      {(configs ?? []).length === 0 && (
        <div className="card">
          <OopsieState compact message="No game configs yet. Add or import one above." />
        </div>
      )}
      {(configs ?? []).map((c) => {
        let fieldSummary: string;
        try {
          const p = parseGameConfig(c.configData);
          const j = p.judgments?.length ?? 0;
          const m = p.metrics?.length ?? 0;
          const mi = p.misc?.length ?? 0;
          fieldSummary = `${j} judge · ${m} metric · ${mi} misc`;
        } catch {
          fieldSummary = 'Invalid JSON';
        }
        return (
          <div className="card" key={c.id}>
            <div className="row">
              {c.id != null && <GameIcon configId={c.id} label={c.gameName} size={60} icon={c.displayIcon ?? null} />}
              <span style={{ flex: 1, minWidth: 140 }}>
                <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                  <strong>{c.gameName}</strong>
                  <span className="muted">v{c.configVersion}</span>
                </div>
                <div className="muted" style={{ fontSize: 12 }}>{fieldSummary}</div>
              </span>
              <Link className="btn" to={`/editor/${c.id}`}>
                <MaterialIcon name="edit" size={16} />
                <span>Edit boxes</span>
              </Link>
              <button className="btn" onClick={() => openEdit(c)}>
                <MaterialIcon name="settings" size={16} />
                <span>Edit</span>
              </button>
              <button className="btn" onClick={() => {
                const safeName = c.gameName.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_|_$/g, '') || 'config';
                downloadFile(`${safeName}.json`, c.configData);
              }}>
                <MaterialIcon name="upload" size={16} />
                <span>Export</span>
              </button>
              <button className="btn danger" onClick={() => askDelete(c)}>
                <MaterialIcon name="delete" size={16} />
                <span>Delete</span>
              </button>
            </div>
          </div>
        );
      })}
      {(deletedConfigs ?? []).length > 0 && (
        <div className="card">
          <h2>Recently deleted</h2>
          {(deletedConfigs ?? []).map((c) => (
            <div className="row" key={c.id} style={{ marginBottom: 8 }}>
              <strong>{c.gameName}</strong>
              <span className="muted">
                {c.deletedScoreIds?.length ?? 0} score{(c.deletedScoreIds?.length ?? 0) === 1 ? '' : 's'}
                {c.deletedAt ? ` · deleted ${new Date(c.deletedAt).toLocaleString()}` : ''}
              </span>
              <span style={{ flex: 1 }} />
              <button className="btn" onClick={() => c.id != null && undoDelete(c.id, c.gameName)}>Restore</button>
              <button
                className="btn danger"
                onClick={async () => {
                  if (c.id == null) return;
                  if (!confirm(`Permanently delete "${c.gameName}"? This cannot be undone.`)) return;
                  try {
                    await db.game_configs.delete(c.id);
                    if (lastDeleted?.id === c.id) setLastDeleted(null);
                    setMsg(`Permanently deleted ${c.gameName}.`);
                  } catch (e) {
                    logError('config permanent delete', e, { configId: c.id });
                    setMsg(`Could not delete: ${errorMessage(e)}`);
                  }
                }}
              >
                Delete permanently
              </button>
            </div>
          ))}
        </div>
      )}
      {deleteTarget && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.52)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="card"
            role="dialog"
            aria-modal="true"
            aria-label="Delete config"
            style={{ maxWidth: 440, width: '100%', background: 'var(--bg)', marginBottom: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Delete {deleteTarget.gameName}?</h2>
            <p className="muted">
              {deleteCount == null ? 'Counting linked scores…' : configDeleteImpact(deleteCount, deleteTarget.gameName)}
            </p>
            <label style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>Type the game name to confirm
              <input
                className="input"
                value={deleteInput}
                autoFocus
                onChange={(e) => setDeleteInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && canConfirmDelete(deleteInput, deleteTarget.gameName)) confirmDelete(); }}
              />
            </label>
            <div className="row">
              <button
                className="btn"
                style={{ color: 'var(--danger)' }}
                disabled={deleteCount == null || !canConfirmDelete(deleteInput, deleteTarget.gameName)}
                onClick={confirmDelete}
              >
                Delete config
              </button>
              <button className="btn" onClick={() => setDeleteTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {showAdd && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.52)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setShowAdd(false)}
        >
          <div
            className="card"
            style={{ maxWidth: 440, width: '100%', background: 'var(--bg)', marginBottom: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Add game config</h2>
            <label style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>Game name
              <input
                className="input"
                value={newName}
                autoFocus
                placeholder="e.g. Project Sekai"
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitAdd(); }}
              />
            </label>
            <label style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>Version
              <input
                className="input"
                type="number"
                min={1}
                step={1}
                value={newVersion}
                onChange={(e) => setNewVersion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submitAdd(); }}
              />
            </label>
            <label className="row" style={{ fontSize: 13, marginBottom: 8, gap: 8 }}>
              <input type="checkbox" checked={newUseRankOcr} onChange={(e) => setNewUseRankOcr(e.target.checked)} />
              <span>Use Rank OCR</span>
            </label>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
              Some games use stylized rank icons that standard OCR cannot read easily.
            </p>
            <label className="row" style={{ fontSize: 13, marginBottom: 8, gap: 8 }}>
              <input type="checkbox" checked={newUseAccuracyOcr} onChange={(e) => setNewUseAccuracyOcr(e.target.checked)} />
              <span>Use Accuracy OCR</span>
            </label>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 12 }}>
              Disable this if the game doesn’t show accuracy percentage. Ritsu will calculate it from judge counts instead.
            </p>
            {addErr && <p style={{ color: 'var(--danger)', fontSize: 12 }}>{addErr}</p>}
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn primary" onClick={submitAdd}>Create</button>
              <button className="btn" onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {editTarget && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.52)', zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setEditTarget(null)}
        >
            <div
            className="card"
            role="dialog"
            aria-modal="true"
            aria-label="Edit game config"
            style={{ maxWidth: 500, width: '100%', maxHeight: '90vh', overflowY: 'auto', background: 'var(--bg)', marginBottom: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h2>Edit {editTarget.gameName}</h2>
            <div className="row" style={{ marginBottom: 14 }}>
              {editTarget.id != null && (
                <GameIcon configId={editTarget.id} label={editName || editTarget.gameName} size={56} icon={editIcon} />
              )}
              <FileButton
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f || editTarget.id == null) return;
                  try {
                    const blob = await fileToIconBlob(f);
                    setEditIcon(blob);
                    setEditIconDirty(true);
                  } catch (err) {
                    logError('config logo', err, { configId: editTarget.id });
                    setEditErr(`Logo failed: ${errorMessage(err)}`);
                  }
                }}
              >
                <MaterialIcon name="upload" size={16} />
                <span>Choose logo</span>
              </FileButton>
              {editIcon && (
                <button
                  className="btn"
                  onClick={() => {
                    setEditIcon(null);
                    setEditIconDirty(true);
                  }}
                >
                  <MaterialIcon name="delete" size={16} />
                  <span>Remove logo</span>
                </button>
              )}
            </div>
            <label style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>Game name
              <input
                className="input"
                value={editName}
                autoFocus
                onChange={(e) => {
                  setEditName(e.target.value);
                  syncEditJsonPatch({ gameName: e.target.value });
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitEdit(); }}
              />
            </label>
            <label style={{ fontSize: 12, display: 'block', marginBottom: 12 }}>Version
              <input
                className="input"
                type="number"
                min={1}
                step={1}
                value={editVersion}
                onChange={(e) => {
                  setEditVersion(e.target.value);
                  const n = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(n) && n >= 1) syncEditJsonPatch({ configVersion: n });
                }}
                onKeyDown={(e) => { if (e.key === 'Enter') void submitEdit(); }}
              />
            </label>
            <label className="row" style={{ fontSize: 13, marginBottom: 8, gap: 8 }}>
              <input
                type="checkbox"
                checked={editUseRankOcr}
                onChange={(e) => {
                  setEditUseRankOcr(e.target.checked);
                  syncEditJsonPatch({ useRankOcr: e.target.checked });
                }}
              />
              <span>Use Rank OCR</span>
            </label>
            <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
              Some games use stylized rank icons that standard OCR cannot read easily.
            </p>
            <label className="row" style={{ fontSize: 13, marginBottom: 8, gap: 8 }}>
              <input
                type="checkbox"
                checked={editUseAccuracyOcr}
                onChange={(e) => {
                  setEditUseAccuracyOcr(e.target.checked);
                  syncEditJsonPatch({ useAccuracyOcr: e.target.checked });
                }}
              />
              <span>Use Accuracy OCR</span>
            </label>
            <p className="muted" style={{ margin: '0 0 12px', fontSize: 12 }}>
              Disable this if the game doesn’t show accuracy percentage. Ritsu will calculate it from judge counts instead.
            </p>
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Achievements &amp; misc fields</div>
              {editMisc.length === 0 ? (
                <p className="muted" style={{ margin: '0 0 8px', fontSize: 12 }}>
                  No achievement/misc fields yet (e.g. FC = Full Combo, AP = All Perfect).
                </p>
              ) : (
                <div style={{ display: 'grid', gap: 6, marginBottom: 8 }}>
                  {editMisc.map((m, i) => (
                    <div className="row" key={`${m.key}-${i}`} style={{ gap: 6, alignItems: 'center' }}>
                      <span className="pill" style={{ fontSize: 11 }}>{m.key}</span>
                      <span style={{ fontSize: 13, flex: 1, minWidth: 0 }}>{m.label}</span>
                      <span className="muted" style={{ fontSize: 11 }}>
                        {m.type === 'boolean' ? 'Achievement (bool)' : m.type === 'number' ? 'Number' : 'Text'}
                      </span>
                      <button
                        className="icon-btn"
                        aria-label={`Remove ${m.label}`}
                        onClick={() => {
                          const next = editMisc.filter((_, idx) => idx !== i);
                          setEditMisc(next);
                          syncEditJsonPatch({ misc: next });
                        }}
                      >
                        <MaterialIcon name="close" size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                <input
                  className="input"
                  style={{ maxWidth: 88, fontSize: 12 }}
                  placeholder="Key (FC)"
                  aria-label="Misc field key"
                  value={newMiscKey}
                  onChange={(e) => setNewMiscKey(e.target.value)}
                />
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 110, fontSize: 12 }}
                  placeholder="Label (Full Combo)"
                  aria-label="Misc field label"
                  value={newMiscLabel}
                  onChange={(e) => setNewMiscLabel(e.target.value)}
                />
                <select
                  className="input"
                  style={{ maxWidth: 118, fontSize: 12 }}
                  aria-label="Misc field type"
                  value={newMiscType}
                  onChange={(e) => {
                    const v = e.target.value;
                    setNewMiscType(v === 'text' ? 'text' : v === 'number' ? 'number' : 'boolean');
                  }}
                >
                  <option value="boolean">Achievement</option>
                  <option value="number">Number</option>
                  <option value="text">Text</option>
                </select>
                <button
                  className="btn"
                  style={{ padding: '6px 10px' }}
                  onClick={() => {
                    const k = newMiscKey.trim();
                    const lbl = newMiscLabel.trim();
                    if (!k || !lbl) {
                      setEditErr('Enter both a key and label for the achievement/misc field.');
                      return;
                    }
                    const existingKeys = new Set(editMisc.filter((m) => typeof m.key === 'string').map((m) => m.key.toLowerCase()));
                    try {
                      const raw = JSON.parse(editJson) as Record<string, unknown>;
                      for (const listKey of ['judgments', 'metrics', 'misc'] as const) {
                        const list = raw[listKey];
                        if (Array.isArray(list)) {
                          for (const item of list) {
                            if (item && typeof item === 'object' && typeof (item as ConfigField).key === 'string') {
                              existingKeys.add((item as ConfigField).key.toLowerCase());
                            }
                          }
                        }
                      }
                    } catch {
                      // Use editMisc keys if raw JSON is temporarily invalid.
                    }
                    if (existingKeys.has(k.toLowerCase())) {
                      setEditErr(`Field key "${k}" already exists in this config.`);
                      return;
                    }
                    const next: ConfigField[] = [...editMisc, { key: k, label: lbl, type: newMiscType }];
                    setEditMisc(next);
                    syncEditJsonPatch({ misc: next });
                    setNewMiscKey('');
                    setNewMiscLabel('');
                    setEditErr('');
                  }}
                >
                  Add
                </button>
              </div>
            </div>
            <details className="help" style={{ marginBottom: 12 }}>
              <summary>Edit raw JSON</summary>
              <textarea
                className="input"
                rows={8}
                value={editJson}
                onChange={(e) => onEditJsonChange(e.target.value)}
                style={{ marginTop: 8, fontFamily: 'monospace', fontSize: 12 }}
                aria-label="Config JSON"
              />
            </details>
            {editErr && <p style={{ color: 'var(--danger)', fontSize: 12 }}>{editErr}</p>}
            <div className="row">
              <button className="btn primary" onClick={() => void submitEdit()}>
                <MaterialIcon name="save" size={16} />
                <span>Save</span>
              </button>
              <button className="btn" onClick={() => setEditTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
