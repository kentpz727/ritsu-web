import { useState } from 'react';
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
import { clearAllData, downloadFile, exportToCsv, exportToJson, importFromJson } from '../lib/db/dexie.ts';

export default function OptionsPage() {
  const [settings, setSettings] = useState<AppearanceSettings>(() => loadAppearance());
  const [msg, setMsg] = useState('');
  const [backupMsg, setBackupMsg] = useState('');
  const [busy, setBusy] = useState(false);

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

        <SummaryCard title="Backups" icon="save">
          <p className="muted" style={{ marginTop: 0 }}>
            Restore deleted configs before exporting their scores. Backups don’t include logos.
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
                if (confirm('Delete all scores? Export a JSON backup first if you want to keep them.')) {
                  void runBackupAction('Delete', async () => {
                    await clearAllData();
                    return 'All scores deleted.';
                  });
                }
              }}
            >
              <MaterialIcon name="delete" size={16} />
              <span>Delete all scores</span>
            </button>
            <Link className="btn" to="/configs">
              <MaterialIcon name="games" size={16} />
              <span>Manage configs</span>
            </Link>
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
    </div>
  );
}
