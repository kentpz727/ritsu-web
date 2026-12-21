import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { listConfigs, saveFullScoreForActiveConfig } from '../lib/db/dexie.ts';
import { parseGameConfig, type GameConfigData } from '../lib/config/types.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import { ScoreFormFields } from './ScoreFormFields.tsx';
import { useToast } from './toast.ts';
import { useScoreForm } from './useScoreForm.ts';
import { MaterialIcon } from './Icon.tsx';
import { OopsieState } from './OopsieState.tsx';

const errStyle = { color: 'var(--danger)', fontSize: 11 } as const;

export function ManualEntryForm() {
  const configs = useLiveQuery(() => listConfigs(), []);
  const toast = useToast();
  const [configId, setConfigId] = useState<number | ''>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const selected = useMemo((): { config: GameConfigData | null; error: string | null } => {
    const row = (configs ?? []).find((c) => c.id === configId);
    if (!row) return { config: null, error: null };
    try {
      return { config: parseGameConfig(row.configData), error: null };
    } catch (e) {
      logError('manual config parse', e, { configId });
      return { config: null, error: errorMessage(e) };
    }
  }, [configs, configId]);
  const selectedCfg = selected.config;

  const f = useScoreForm(selectedCfg);

  useEffect(() => {
    f.reset();
    setErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configId]);

  async function saveManual() {
    if (saving || configId === '' || !selectedCfg) return;
    const { errors: errs, collected } = f.collect();
    setErrors(errs);
    if (!collected) return;
    setSaving(true);
    try {
      const saved = await saveFullScoreForActiveConfig({ configId: Number(configId), ...collected });
      if (!saved.duplicate) {
        f.reset();
        setErrors({});
      }
      toast(
        saved.duplicate ? 'This play is already in the library — duplicate skipped.' : 'Score saved.',
        saved.duplicate ? 'info' : 'success',
      );
    } catch (e) {
      logError('manual save', e, { configId });
      toast(`Could not save score: ${errorMessage(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      {configs?.length === 0 ? (
        <OopsieState
          compact
          message="No game configs yet."
          actions={
            <Link className="btn primary" to="/configs">
              <MaterialIcon name="games" />Add a game
            </Link>
          }
        />
      ) : (
        <>
          <div className="row" style={{ marginBottom: 12 }}>
            <select
              className="input"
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
          </div>
          {selected.error && <p style={errStyle}>Could not read this game config: {selected.error}</p>}
          <ScoreFormFields f={f} errors={errors} config={selectedCfg} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={saveManual} disabled={!selectedCfg || saving}>
              <MaterialIcon name="save" />{saving ? 'Saving…' : 'Save score'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
