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

export default function OptionsPage() {
  const [settings, setSettings] = useState<AppearanceSettings>(() => loadAppearance());
  const [msg, setMsg] = useState('');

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
    <div className="split">
      <section>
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
      </section>

      <div className="divider" />

      <section>
        <SummaryCard title="Help & Guide" icon="auto_graph">
          <h3 style={{ marginTop: 0 }}>Importing Scores</h3>
          <p className="muted">
            Open <Link to="/import">Import</Link> to scan result screenshots with on-device OCR, or press <kbd>Ctrl</kbd>+<kbd>V</kbd> anywhere outside a text input to paste a screenshot straight into Import.
          </p>

          <h3>Game Configs & Box Editor</h3>
          <p className="muted">
            Manage game templates under <Link to="/configs">Game configs</Link>. Use the Box Editor to draw OCR regions for song title, difficulty, score, accuracy, combo, and judgments.
          </p>

          <h3>Data, Backups & Sharing</h3>
          <p className="muted">
            All scores and configs stay locally in your browser’s IndexedDB. Visit <Link to="/data">Data</Link> to view activity, sort top scores by Accuracy or Combo, export JSON/CSV backups, or share a 1080×1080 summary PNG.
          </p>

          <h3>Desktop Layout</h3>
          <p className="muted" style={{ marginBottom: 0 }}>
            On desktop, the left pane mirrors the compact mobile view while the right pane shows extended details and graphs inline without popups.
          </p>
        </SummaryCard>
      </section>
    </div>
  );
}
