import { useEffect, useRef, useState } from 'react';
import { updateFullScore, type FullScore } from '../lib/db/dexie.ts';
import type { GameConfigData } from '../lib/config/types.ts';
import { errorMessage, logError } from '../lib/errors.ts';
import { ScoreFormFields } from './ScoreFormFields.tsx';
import { useToast } from './toast.ts';
import { useScoreForm } from './useScoreForm.ts';

/** Edit a saved score. Nothing persists unless every changed detail validates. */
export function EditScoreDialog({
  item,
  config,
  onClose,
}: {
  item: FullScore;
  config?: GameConfigData | null;
  onClose: () => void;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const toast = useToast();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) dlg.showModal();
    return () => {
      if (dlg?.open) dlg.close();
    };
  }, []);
  const f = useScoreForm(config ?? null, {
    songTitle: item.score.songTitle,
    difficultyName: item.score.difficultyName,
    difficultyVal: item.score.difficultyVal,
    totalScore: String(item.score.totalScore),
    maxCombo: String(item.score.maxCombo),
    accuracy: String(item.score.accuracy),
    playRank: item.score.playRank,
    playedAt: item.score.playTimestamp,
    dyn: Object.fromEntries(item.details.map((d) => [d.key, d.value])),
  });

  async function save() {
    const { errors: errs, collected } = f.collect();
    setErrors(errs);
    if (!collected || item.score.id == null) return;
    setSaving(true);
    try {
      const { details: _ignored, ...patch } = collected;
      // Without its game config the metric fields can't render — preserve them as-is.
      const details = config
        ? collected.details
        : item.details.map((d) => ({ key: d.key, value: d.value, category: d.category }));
      await updateFullScore(item.score.id, patch, details);
      onClose();
    } catch (e) {
      logError('score update', e, { scoreId: item.score.id });
      toast(`Could not save changes: ${errorMessage(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="ritsu"
      aria-label={`Edit score ${item.score.songTitle}`}
      style={{ maxWidth: 640, width: 'calc(100% - 32px)', maxHeight: '90vh', overflowY: 'auto' }}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      onClick={(e) => {
        if (!saving && e.target === e.currentTarget) onClose();
      }}
    >
      <h2 style={{ marginTop: 0, overflowWrap: 'anywhere' }}>Edit score — {item.score.songTitle}</h2>
      {!config && (
        <p className="muted">
          Game config missing. Saved metrics won’t change.
        </p>
      )}
      <ScoreFormFields f={f} errors={errors} config={config ?? null} />
      <div className="row" style={{ marginTop: 12, justifyContent: 'flex-end' }}>
        <button className="btn" disabled={saving} onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" onClick={() => void save()} disabled={saving}>
          Save changes
        </button>
      </div>
    </dialog>
  );
}
