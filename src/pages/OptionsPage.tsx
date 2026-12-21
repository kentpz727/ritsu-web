import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileButton } from '../components/FileButton.tsx';
import { MaterialIcon } from '../components/Icon.tsx';
import { SummaryCard } from '../components/SummaryCards.tsx';
import {
  DEFAULT_APPEARANCE,
  THEME_PRESETS,
  contrastRatio,
  fileToFaviconDataUrl,
  loadAppearance,
  resolveThemeMode,
  resolveThemeVars,
  saveAppearance,
  type AppearanceSettings,
  type PaletteMode,
  type SurfaceStyle,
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
        let obj: unknown;
        if (rec.configData && typeof rec.configData === 'object') {
          obj = rec.configData;
        } else if (typeof rec.configData === 'string') {
          try {
            obj = JSON.parse(rec.configData) as unknown;
          } catch (e) {
            errors.push(`Invalid configData JSON: ${errorMessage(e)}`);
            continue;
          }
        } else {
          obj = entry;
        }
        const result = validateGameConfigObject(obj);
        if (!result.config || result.errors.length > 0) {
          errors.push(formatConfigIssues(result.errors));
          continue;
        }
        const rawVer = rec.configVersion;
        const parsedVer = rawVer !== null && rawVer !== undefined && !(typeof rawVer === 'string' && rawVer.trim() === '')
          ? Number(rawVer)
          : NaN;
        const ver = Number.isFinite(parsedVer)
          ? Math.max(1, Math.trunc(parsedVer))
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
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      try {
        saveAppearance(next);
      } catch (e) {
        logError('save appearance', e);
        setMsg(`Could not save setting: ${errorMessage(e)}`);
      }
      return next;
    });
  }

  async function onPickFavicon(file: File) {
    try {
      const dataUrl = await fileToFaviconDataUrl(file);
      let saved = true;
      setSettings((prev) => {
        const next = { ...prev, customFavicon: dataUrl };
        try {
          saveAppearance(next);
        } catch (e) {
          saved = false;
          logError('custom favicon save', e);
          setMsg(`Icon could not be saved (storage full?): ${errorMessage(e)}`);
        }
        return saved ? next : prev;
      });
      if (saved) setMsg('Custom tab icon updated.');
    } catch (e) {
      logError('custom favicon', e);
      setMsg(`Icon failed: ${errorMessage(e)}`);
    }
  }

  return (
    <div style={{ maxWidth: 640 }}>
      <h1 className="page-title">Options</h1>

        <SummaryCard title="Theme & Colors" icon="settings">
          <div style={{ marginBottom: 14 }}>
            <div className="muted" style={{ marginBottom: 6 }}>Theme mode</div>
            <div className="row" style={{ gap: 6 }}>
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

          <div style={{ marginBottom: 14 }}>
            <div className="muted" style={{ marginBottom: 6 }}>Color palette</div>
            <div className="row" style={{ gap: 6 }}>
              {([
                ['default', 'Default Ritsu'],
                ['preset', 'Presets'],
                ['custom', 'Custom'],
              ] as Array<[PaletteMode, string]>).map(([id, label]) => (
                <button
                  key={id}
                  className="more-link"
                  aria-pressed={settings.palette === id}
                  onClick={() => update({ palette: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {settings.palette !== 'default' && (
            <div style={{ marginBottom: 14 }}>
              <div className="muted" style={{ marginBottom: 6 }}>Surface tint</div>
              <div className="row" style={{ gap: 6 }}>
                {([
                  ['tinted', 'Tinted'],
                  ['neutral', 'Neutral'],
                ] as Array<[SurfaceStyle, string]>).map(([id, label]) => (
                  <button
                    key={id}
                    className="more-link"
                    aria-pressed={settings.surfaceStyle === id}
                    onClick={() => update({ surfaceStyle: id })}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {settings.palette === 'preset' && (
            <div style={{ marginBottom: 14 }}>
              <div className="muted" style={{ marginBottom: 6 }}>Choose preset</div>
              <div className="theme-swatch-grid">
                {THEME_PRESETS.map((p) => {
                  const previewMode = resolveThemeMode(settings.theme);
                  const preview = resolveThemeVars({ ...settings, palette: 'preset', presetId: p.id }, previewMode);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="theme-swatch"
                      aria-pressed={settings.presetId === p.id}
                      onClick={() => update({ palette: 'preset', presetId: p.id })}
                    >
                      <span className="row" style={{ gap: 4 }}>
                        <span style={{ width: 18, height: 18, borderRadius: 5, background: preview['--bg'], border: '1px solid var(--line)' }} />
                        <span style={{ width: 18, height: 18, borderRadius: 5, background: preview['--card'], border: '1px solid var(--line)' }} />
                        <span style={{ width: 18, height: 18, borderRadius: 99, background: preview['--accent'] }} />
                        <span style={{ width: 14, height: 14, borderRadius: 99, background: preview['--rank'] }} />
                      </span>
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {settings.palette === 'custom' && (
            <div className="row" style={{ gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
              <label className="more-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="color"
                  aria-label="Custom dark mode color"
                  value={settings.customDark}
                  onChange={(e) => update({ palette: 'custom', customDark: e.target.value })}
                  style={{ width: 24, height: 20, padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                />
                <span>Dark: <code>{settings.customDark}</code></span>
              </label>
              <label className="more-link" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="color"
                  aria-label="Custom light mode color"
                  value={settings.customLight}
                  onChange={(e) => update({ palette: 'custom', customLight: e.target.value })}
                  style={{ width: 24, height: 20, padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                />
                <span>Light: <code>{settings.customLight}</code></span>
              </label>
            </div>
          )}

          {(() => {
            const mode = resolveThemeMode(settings.theme);
            const pv = resolveThemeVars(settings, mode);
            const ratio = contrastRatio(pv['--accent'], mode === 'light' ? pv['--panel'] : pv['--bg']);
            return (
              <div style={{ marginBottom: 12 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <span className="muted">Preview ({mode})</span>
                  <span className="muted" style={{ fontSize: 11 }}>Accent contrast {ratio.toFixed(1)}:1</span>
                </div>
                <div className="theme-preview" style={{ background: pv['--bg'], borderColor: pv['--line'], color: pv['--text'] }}>
                  <div
                    className="row"
                    style={{
                      background: pv['--panel'],
                      border: `1px solid ${pv['--line']}`,
                      borderRadius: 10,
                      padding: '8px 10px',
                      gap: 10,
                    }}
                  >
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        background: pv['--card'],
                        color: pv['--rank'],
                        fontWeight: 800,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flex: 'none',
                      }}
                    >
                      S
                    </span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 650 }}>Sample Chart</div>
                      <div className="row" style={{ gap: 5, marginTop: 2 }}>
                        <span style={{ background: pv['--rank'], color: mode === 'light' ? '#fff' : '#000', borderRadius: 5, padding: '1px 6px', fontSize: 10, fontWeight: 600 }}>
                          Master
                        </span>
                        <span style={{ border: `1px solid ${pv['--accent']}`, color: pv['--accent'], borderRadius: 5, padding: '0px 5px', fontSize: 10, fontWeight: 700 }}>
                          FC
                        </span>
                        <span style={{ color: pv['--muted'], fontSize: 11 }}>99.12%</span>
                      </div>
                    </span>
                    <span
                      style={{
                        background: pv['--accent'],
                        color: pv['--accent-fg'],
                        borderRadius: 8,
                        padding: '5px 10px',
                        fontSize: 12,
                        fontWeight: 650,
                        flex: 'none',
                      }}
                    >
                      Action
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}

          {(settings.palette !== 'default' || settings.theme !== 'dark' || settings.surfaceStyle !== 'tinted') && (
            <button
              type="button"
              className="btn"
              onClick={() => update({
                theme: DEFAULT_APPEARANCE.theme,
                palette: DEFAULT_APPEARANCE.palette,
                presetId: DEFAULT_APPEARANCE.presetId,
                customDark: DEFAULT_APPEARANCE.customDark,
                customLight: DEFAULT_APPEARANCE.customLight,
                surfaceStyle: DEFAULT_APPEARANCE.surfaceStyle,
              })}
            >
              Reset theme
            </button>
          )}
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
                <MaterialIcon name="upload" size={16} />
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
                <MaterialIcon name="upload" size={16} />
                <span>Export CSV</span>
              </button>
              <FileButton disabled={busy} accept=".json" onChange={(e) => e.target.files?.[0] && onImportFile(e.target.files[0])}>
                <MaterialIcon name="download" size={16} />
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
                <MaterialIcon name="upload" size={16} />
                <span>Export configs</span>
              </button>
              <FileButton disabled={busy} accept=".json" onChange={(e) => e.target.files?.[0] && onImportConfigsFile(e.target.files[0])}>
                <MaterialIcon name="download" size={16} />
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
