import { useMemo, useState } from 'react';
import { hasSlot, isAccuracyEnabled, isRankEnabled, type GameConfigData } from '../lib/config/types.ts';
import { fromLocalInputValue, toLocalInputValue } from '../lib/calc/dates.ts';
import { calculateAccuracy, parseDifficultySort, universalCombo } from '../lib/calc/scoring.ts';
import { stripLeadingZeros } from '../lib/ocr/image.ts';

export interface ScoreFormState {
  songTitle: string;
  difficultyName: string;
  difficultyVal: string;
  totalScore: string;
  maxCombo: string;
  accuracy: string;
  playRank: string;
}

export interface ScoreFormInitial extends Partial<ScoreFormState> {
  playedAt?: number;
  dyn?: Record<string, string>;
}

export interface CollectedScore {
  songTitle: string;
  difficultyName: string;
  difficultyVal: string;
  difficultySortValue: number;
  totalScore: number;
  maxCombo: number;
  accuracy: number;
  playRank: string;
  playTimestamp: number;
  details: Array<{ key: string; value: string; category: string }>;
}

const EMPTY_FORM: ScoreFormState = {
  songTitle: '',
  difficultyName: '',
  difficultyVal: '',
  totalScore: '',
  maxCombo: '',
  accuracy: '',
  playRank: 'S',
};

/**
 * Shared state + validation for every score write path (manual entry, edit).
 * Invalid input never saves: collect() returns per-field errors instead.
 */
export function useScoreForm(config: GameConfigData | null, initial?: ScoreFormInitial) {
  const [form, setForm] = useState<ScoreFormState>({ ...EMPTY_FORM, ...pickForm(initial) });
  const [dyn, setDyn] = useState<Record<string, string>>({ ...(initial?.dyn ?? {}) });
  const [playedAt, setPlayedAt] = useState(() =>
    initial?.playedAt != null ? toLocalInputValue(initial.playedAt) : toLocalInputValue(Date.now()),
  );

  const showDiffName = hasSlot(config, 'difficultyNameRect');
  const showLevel = hasSlot(config, 'difficultyValRect');
  const showScore = hasSlot(config, 'scoreRect');
  const showCombo = hasSlot(config, 'comboRect');
  const showAccuracy = isAccuracyEnabled(config);
  const showRank = isRankEnabled(config);
  const hasNumericJudgments = (config?.judgments ?? []).some((j) => j.type !== 'boolean' && j.type !== 'text');
  // No visible accuracy in the screenshot (or OCR explicitly off): derive it from judgments when available.
  const computedMode =
    !!config && config.useAccuracyOcr !== true && (config.useAccuracyOcr === false || !config.accuracyRect) && hasNumericJudgments;
  const judgmentVals = useMemo(() => {
    const vals: Record<string, number> = {};
    for (const j of config?.judgments ?? []) {
      if (j.type === 'boolean' || j.type === 'text') continue;
      vals[j.key] = Number(dyn[j.key]) || 0;
    }
    return vals;
  }, [config, dyn]);
  const computedAccuracy = useMemo(() => {
    if (!computedMode || !config || !hasNumericJudgments) return null;
    return calculateAccuracy(judgmentVals, config);
  }, [computedMode, config, hasNumericJudgments, judgmentVals]);
  // No combo box on screen: combo falls back to hits (all judgments except miss).
  const comboFallback = !!config && !hasSlot(config, 'comboRect');
  const fallbackCombo = useMemo(() => {
    if (!comboFallback || !config) return null;
    return universalCombo(config, judgmentVals);
  }, [comboFallback, config, judgmentVals]);

  function reset(next?: ScoreFormInitial) {
    setForm({ ...EMPTY_FORM, ...pickForm(next) });
    setDyn({ ...(next?.dyn ?? {}) });
    setPlayedAt(next?.playedAt != null ? toLocalInputValue(next.playedAt) : toLocalInputValue(Date.now()));
  }

  function collect(): { errors: Record<string, string>; collected: CollectedScore | null } {
    const errors: Record<string, string> = {};
    // Preserve punctuation, decimals, '+', and mixed scripts on manual/edit saves.
    const songTitle = form.songTitle.trim().replace(/\s+/g, ' ');
    if (!songTitle) errors.songTitle = 'Song title is required.';

    let difficultyVal = '';
    if (showLevel) {
      const cleanedLevel = form.difficultyVal.replace(/^\s*lvl?\.?\s*:?\s*/i, '').trim();
      if (!/[0-9]/.test(cleanedLevel)) errors.difficultyVal = 'Level must contain a number.';
      else difficultyVal = cleanedLevel;
    }

    let totalScore = 0;
    if (showScore) {
      const rawScore = form.totalScore.trim().replace(/,/g, '');
      if (!/^\d+$/.test(rawScore)) errors.totalScore = 'Score must be a whole number.';
      else totalScore = Number(stripLeadingZeros(rawScore)) || 0;
    }

    let maxCombo = 0;
    if (showCombo && !comboFallback) {
      const rawCombo = form.maxCombo.trim().replace(/,/g, '');
      if (!/^\d+$/.test(rawCombo)) errors.maxCombo = 'Combo must be a whole number.';
      else maxCombo = Number(stripLeadingZeros(rawCombo)) || 0;
    } else if (comboFallback && fallbackCombo != null) {
      maxCombo = fallbackCombo;
    }

    let accuracy = 0;
    if (showAccuracy && !computedMode) {
      const rawAcc = form.accuracy.trim();
      const n = rawAcc === '' ? NaN : Number(rawAcc);
      if (!Number.isFinite(n) || n < 0 || n > 100) errors.accuracy = 'Accuracy must be a number 0–100.';
      else accuracy = n;
    } else if (computedMode && computedAccuracy != null) {
      accuracy = computedAccuracy;
    }

    let playRank = '';
    if (showRank) {
      const cleanedRank = form.playRank.trim().toUpperCase();
      if (!cleanedRank || !/^[A-Z0-9+-]+$/.test(cleanedRank) || !/[A-Z]/.test(cleanedRank)) {
        errors.playRank = 'Rank must include letters (e.g. S, S+, AAA).';
      } else {
        playRank = cleanedRank;
      }
    }

    const parsedTs = fromLocalInputValue(playedAt);
    if (parsedTs == null) errors.playedAt = 'Pick a valid date and time.';
    // Keep exact seconds/ms on Edit when the user did not alter the datetime-local minute.
    const playTimestamp =
      parsedTs != null && initial?.playedAt != null && toLocalInputValue(initial.playedAt) === playedAt
        ? initial.playedAt
        : parsedTs;

    const details: Array<{ key: string; value: string; category: string }> = [];
    if (config) {
      const checkNumeric = (key: string, label: string, raw: string, integerOnly: boolean): string | null => {
        const t = raw.trim();
        if (t === '') return null;
        if (integerOnly) {
          if (!/^\d+$/.test(t) || !Number.isFinite(Number(t))) {
            errors[`dyn:${key}`] = `${label} must be a whole number.`;
            return null;
          }
          return stripLeadingZeros(t);
        }
        if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(t) || !Number.isFinite(Number(t))) {
          errors[`dyn:${key}`] = `${label} must be a number.`;
          return null;
        }
        const neg = t.startsWith('-');
        const abs = stripLeadingZeros(neg ? t.slice(1) : t);
        return neg && abs !== '0' ? `-${abs}` : abs;
      };
      for (const f of config.judgments ?? []) {
        const v = (dyn[f.key] ?? '').trim();
        if (!v) continue;
        if (f.type === 'boolean') {
          details.push({ key: f.key, value: v.toLowerCase() === 'true' ? 'true' : 'false', category: 'Judgment' });
          continue;
        }
        if (f.type === 'text') {
          details.push({ key: f.key, value: v, category: 'Judgment' });
          continue;
        }
        const cleaned = checkNumeric(f.key, f.label, v, true);
        if (cleaned) details.push({ key: f.key, value: cleaned, category: 'Judgment' });
      }
      for (const f of config.metrics ?? []) {
        const v = (dyn[f.key] ?? '').trim();
        if (!v) continue;
        if (f.type === 'boolean') {
          details.push({ key: f.key, value: v.toLowerCase() === 'true' ? 'true' : 'false', category: 'Metric' });
          continue;
        }
        if (f.type === 'text') details.push({ key: f.key, value: v, category: 'Metric' });
        else {
          const cleaned = checkNumeric(f.key, f.label, v, false);
          if (cleaned) details.push({ key: f.key, value: cleaned, category: 'Metric' });
        }
      }
      for (const f of config.misc ?? []) {
        const v = (dyn[f.key] ?? '').trim();
        if (!v) continue;
        if (f.type === 'boolean') details.push({ key: f.key, value: v.toLowerCase() === 'true' ? 'true' : 'false', category: 'Misc' });
        else if (f.type === 'number') {
          const cleaned = checkNumeric(f.key, f.label, v, false);
          if (cleaned) details.push({ key: f.key, value: cleaned, category: 'Misc' });
        } else details.push({ key: f.key, value: v, category: 'Misc' });
      }
    }

    if (Object.keys(errors).length > 0) return { errors, collected: null };
    return {
      errors,
      collected: {
        songTitle,
        difficultyName: form.difficultyName.trim() || 'Unknown',
        difficultyVal,
        difficultySortValue: showLevel ? parseDifficultySort(difficultyVal) : 0,
        totalScore,
        maxCombo,
        accuracy,
        playRank,
        playTimestamp: playTimestamp ?? Date.now(),
        details,
      },
    };
  }

  return {
    form, setForm, dyn, setDyn, playedAt, setPlayedAt,
    showDiffName, showLevel, showScore, showCombo, showAccuracy, showRank,
    computedMode, computedAccuracy, comboFallback, fallbackCombo,
    reset, collect,
  };
}

function pickForm(initial?: ScoreFormInitial): Partial<ScoreFormState> {
  if (!initial) return {};
  const { playedAt: _p, dyn: _d, ...rest } = initial;
  return rest;
}

/** Shape consumed by the shared score fields (P-10). */
export type ScoreFormController = ReturnType<typeof useScoreForm>;
