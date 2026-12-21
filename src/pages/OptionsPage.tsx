import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileButton } from '../components/FileButton.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { SummaryCard } from '../components/SummaryCards.tsx';
import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT,
  fileToFaviconDataUrl,
  loadAppearance,
  saveAppearance,
  type AppearanceSettings,
  type ThemeMode,
} from '../lib/appearance.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import {
  clearAllData,
  downloadFile,
  exportToCsv,
  exportToJson,
  importFromJson,
  listConfigs,
  upsertConfig,
} from '../lib/db/dexie.ts';
import { formatConfigIssues, validateGameConfigObject } from '../lib/config/types.ts';

export default function OptionsPage() {
  const [settings, setSettings] = useState<AppearanceSettings>(() => loadAppearance());
  const [msg, setMsg] = useState('');
  const [backupMsg, setBackupMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteAck, setDeleteAck] = useState(false);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  async function runBackupAction(label: string, action: () => Promise<string>) {
    setBusy(true);
    setBackupMsg(`${label}…`);
    try {
      setBackupMsg(await action());
    } catch (e) {
      logError(label, e);
      setBackupMsg(`${label} failed: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  }

  function onImportFile(file: File) {
    return runBackupAction('Import', async () => {
      const text = await file.text();
      const r = await importFromJson(text);
      return (
        `Imported ${r.imported} scores and ${r.configsImported} configs from ${file.name}` +
          (r.duplicates > 0 ? ` (duplicates skipped: ${r.duplicates})` : '') +
          (r.skippedGames.length > 0 ? ` (skipped unknown games: ${r.skippedGames.join(', ')}) — import their configs first.` : '')
      );
    });
  }

  function onExportConfigs() {
    return runBackupAction('Config export', async () => {
      const configs = await listConfigs();
      const payload = configs.map((c) => {
        let configData: unknown = c.configData;
        try {
          configData = JSON.parse(c.configData) as unknown;
        } catch {
          // Keep raw string if a stored config is malformed so export doesn't abort.
        }
        return {
          gameName: c.gameName,
          configVersion: c.configVersion,
          configData,
        };
      });
      downloadFile(`ritsu-configs-${Date.now()}.json`, JSON.stringify(payload, null, 2));
      return `Exported ${configs.length} config${configs.length === 1 ? '' : 's'}.`;
    });
  }

  function onImportConfigsFile(file: File) {
    return runBackupAction('Config import', async () => {
      const raw: unknown = JSON.parse(await file.text());
      const list = Array.isArray(raw) ? raw : [raw];
      const existingByName = new Map((await listConfigs()).map((c) => [c.gameName, c]));
      let imported = 0;
      let unchanged = 0;
      const errors: string[] = [];
      for (const entry of list) {
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Record<string, unknown>;
        const obj = rec.configData && typeof rec.configData === 'object'
          ? rec.configData
          : typeof rec.configData === 'string'
            ? JSON.parse(rec.configData)
            : entry;
        const result = validateGameConfigObject(obj);
        if (!result.config || result.errors.length > 0) {
          errors.push(formatConfigIssues(result.errors));
          continue;
        }
        const ver = Number.isFinite(Number(rec.configVersion))
          ? Math.max(1, Math.trunc(Number(rec.configVersion)))
          : (result.config.configVersion ?? 1);
        const existing = existingByName.get(result.config.gameName);
        const willWrite = !existing || existing.deletedAt != null || ver > existing.configVersion;
        await upsertConfig(result.config.gameName, JSON.stringify(result.config), ver);
        if (willWrite) imported++;
        else unchanged++;
      }
      if (imported === 0 && unchanged === 0 && errors.length > 0) {
        throw new Error(errors[0]);
      }
      return (
        `Imported ${imported} config${imported === 1 ? '' : 's'} from ${file.name}` +
        (unchanged > 0 ? ` (${unchanged} unchanged — existing version is newer or equal)` : '') +
        (errors.length > 0 ? ` (${errors.length} skipped due to validation errors)` : '') +
        '.'
      );
    });
  }

  function update(patch: Partial<AppearanceSettings>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveAppearance(next);
  }

  async function onPickFavicon(file: File) {
    try {
      const dataUrl = await fileToFaviconDataUrl(file);
      update({ customFavicon: dataUrl });
      setMsg('Custom tab icon updated.');
    } catch (e) {
      logError('custom favicon', e);
      setMsg(`Icon failed: ${errorMessage(e)}`);
    }
  }

  return (
    <div style={{ maxWidth: 640 }}>
      <h1 className="page-title">Options</h1>

        <SummaryCard title="Theme & Accent" icon="settings">
          <div style={{ marginBottom: 14 }}>
            <div className="muted" style={{ marginBottom: 6 }}>Theme mode</div>
            <div className="row">
              {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  className="more-link"
                  aria-pressed={settings.theme === mode}
                  onClick={() => update({ theme: mode })}
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="muted" style={{ marginBottom: 6 }}>Accent color</div>
            <div className="row">
              {ACCENT_PRESETS.map((p) => (
                <button
                  key={p.value}
                  className="more-link"
                  aria-pressed={settings.accent.toLowerCase() === p.value}
                  onClick={() => update({ accent: p.value })}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-block',
                      width: 10,
                      height: 10,
                      borderRadius: 99,
                      background: p.value,
                      marginRight: 6,
                    }}
                  />
                  {p.name}
                </button>
              ))}
              <label className="more-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>Custom</span>
                <input
                  type="color"
                  aria-label="Custom accent color"
                  value={settings.accent}
                  onChange={(e) => update({ accent: e.target.value })}
                  style={{ width: 22, height: 18, padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                />
              </label>
              {settings.accent !== DEFAULT_ACCENT && (
                <button className="btn" onClick={() => update({ accent: DEFAULT_ACCENT })}>
                  Reset accent
                </button>
              )}
            </div>
          </div>
        </SummaryCard>

        <SummaryCard title="Custom App Icon" icon="photo_library" subtitle="Tab & bookmark icon">
          <p className="muted" style={{ marginTop: 0 }}>
            Browsers don’t allow web apps to rewrite OS desktop icons automatically, but you can set a custom tab/bookmark icon locally here.
          </p>
          <div className="row">
            <img
              src={settings.customFavicon || '/favicon.svg'}
              alt="Current app icon"
              width={40}
              height={40}
              style={{ borderRadius: 8, border: '1px solid var(--line)', background: 'var(--bg)', objectFit: 'cover' }}
            />
            <FileButton accept="image/*" onChange={(e) => e.target.files?.[0] && void onPickFavicon(e.target.files[0])}>
              <MaterialIcon name="upload" />
              <span>Choose icon</span>
            </FileButton>
            {settings.customFavicon && (
              <button
                className="btn"
                onClick={() => {
                  update({ customFavicon: null });
                  setMsg('Restored default icon.');
                }}
              >
                Reset
              </button>
            )}
          </div>
          {msg && <p className="muted" role="status" style={{ marginBottom: 0 }}>{msg}</p>}
        </SummaryCard>

        <SummaryCard title="Import & Export" icon="save">
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Play Data</div>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: 12 }}>
              Export or restore your scores. Restore deleted configs before importing score-only exports.
            </p>
            <div className="row">
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  runBackupAction('JSON export', async () => {
                    downloadFile(`ritsu-${Date.now()}.json`, await exportToJson());
                    return 'JSON download started.';
                  })
                }
              >
                <MaterialIcon name="download" size={16} />
                <span>Export JSON</span>
              </button>
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  runBackupAction('CSV export', async () => {
                    downloadFile(`ritsu-${Date.now()}.csv`, await exportToCsv(), 'text/csv');
                    return 'CSV download started.';
                  })
                }
              >
                <MaterialIcon name="download" size={16} />
                <span>Export CSV</span>
              </button>
              <FileButton disabled={busy} accept=".json" onChange={(e) => e.target.files?.[0] && onImportFile(e.target.files[0])}>
                <MaterialIcon name="upload" size={16} />
                <span>Import JSON</span>
              </FileButton>
              <button
                className="btn danger"
                disabled={busy}
                onClick={() => {
                  setDeleteAck(false);
                  deleteDialogRef.current?.showModal();
                }}
              >
                <MaterialIcon name="delete" size={16} />
                <span>Delete all scores</span>
              </button>
            </div>
          </div>
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Configurations</div>
            <p className="muted" style={{ margin: '0 0 8px', fontSize: 12 }}>
              Export or import game config JSON files (single config or bundle). Logos aren’t included.
            </p>
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => void onExportConfigs()}>
                <MaterialIcon name="download" size={16} />
                <span>Export configs</span>
              </button>
              <FileButton disabled={busy} accept=".json" onChange={(e) => e.target.files?.[0] && onImportConfigsFile(e.target.files[0])}>
                <MaterialIcon name="upload" size={16} />
                <span>Import config JSON</span>
              </FileButton>
              <Link className="btn" to="/configs">
                <MaterialIcon name="games" size={16} />
                <span>Manage configs</span>
              </Link>
            </div>
          </div>
          {backupMsg && <p className="muted" role="status" style={{ marginBottom: 0 }}>{backupMsg}</p>}
        </SummaryCard>

        <SummaryCard title="Developer Tools" icon="bug_report">
          <p className="muted" style={{ marginTop: 0 }}>
            Inspect local IndexedDB tables, seed test entries, or benchmark OCR engines.
          </p>
          <Link className="btn" to="/debug">
            <MaterialIcon name="bug_report" />
            <span>Open Debug tools</span>
          </Link>
        </SummaryCard>

        <dialog
          ref={deleteDialogRef}
          className="ritsu"
          aria-label="Clear All Data"
          style={{ maxWidth: 420 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) deleteDialogRef.current?.close();
          }}
        >
          <h2 style={{ marginTop: 0 }}>Clear All Data?</h2>
          <p className="muted">
            This permanently deletes all saved scores in this browser. Export a JSON backup first if you want to keep them.
          </p>
          <label className="row" style={{ gap: 8, marginBottom: 14, fontSize: 13 }}>
            <input type="checkbox" checked={deleteAck} onChange={(e) => setDeleteAck(e.target.checked)} />
            <span>I understand that this action cannot be undone.</span>
          </label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => deleteDialogRef.current?.close()}>
              Cancel
            </button>
            <button
              className="btn danger"
              disabled={!deleteAck || busy}
              onClick={() => {
                deleteDialogRef.current?.close();
                void runBackupAction('Delete', async () => {
                  await clearAllData();
                  return 'All scores deleted.';
                });
              }}
            >
              Delete Everything
            </button>
          </div>
        </dialog>
    </div>
  );
}
