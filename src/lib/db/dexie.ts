// Dexie.js port of Android Room `ScoreDatabase`.
// Tables + indexes intentionally mirror Room so Android JSON/CSV exports stay importable.
import Dexie, { type Table } from 'dexie';
import { finiteOr } from '../numbers.ts';
import { validateGameConfigJson } from '../config/schema.ts';

export interface GameConfigRow {
  id?: number;
  gameName: string;
  configData: string; // raw GameConfigData JSON (same as Room)
  configVersion: number;
  displayIconName?: string | null;
  /** Game logo image (downscaled PNG blob). Unindexed: no migration needed. */
  displayIcon?: Blob | null;
  /** Soft-delete marker. Deleted configs stay recoverable and are hidden from active lists. */
  deletedAt?: number | null;
  /** Score ids unlinked by the soft delete, replayed by undo. */
  deletedScoreIds?: number[] | null;
}

export interface ScoreRow {
  id?: number;
  configId: number;
  songTitle: string;
  difficultyName: string;
  difficultyVal: string;
  difficultySortValue: number;
  totalScore: number;
  maxCombo: number;
  accuracy: number;
  playRank: string;
  playTimestamp: number;
  importTimestamp: number;
}

export interface ScoreDetailRow {
  detailId?: number;
  scoreId: number;
  key: string;
  value: string;
  category: string;
}

export interface FullScore {
  score: ScoreRow;
  details: ScoreDetailRow[];
  gameName: string;
}

export class RitsuDB extends Dexie {
  game_configs!: Table<GameConfigRow, number>;
  generic_scores!: Table<ScoreRow, number>;
  score_details!: Table<ScoreDetailRow, number>;

  constructor() {
    super('RitsuDatabase');
    this.version(1).stores({
      game_configs: '++id, &gameName',
      generic_scores: '++id, configId, songTitle, playTimestamp, importTimestamp, [configId+songTitle+difficultyName+difficultyVal]',
      score_details: '++detailId, scoreId, key',
    });
  }
}

export const db = new RitsuDB();

// ---- repositories (port of ScoreRepository / ConfigManager / DataManager) ----

/** Scores left without a game config point at this sentinel instead of a missing row. */
export const UNLINKED_CONFIG_ID = 0;

/** Active configs only; soft-deleted rows are listed by listDeletedConfigs(). */
export async function listConfigs(): Promise<GameConfigRow[]> {
  return db.game_configs.filter((c) => c.deletedAt == null).toArray();
}

export async function listDeletedConfigs(): Promise<GameConfigRow[]> {
  return db.game_configs.filter((c) => c.deletedAt != null).toArray();
}

export async function countScoresForConfig(configId: number): Promise<number> {
  return db.generic_scores.where('configId').equals(configId).count();
}

/**
 * Soft-delete a config: hide it, unlink its scores to the sentinel id, and
 * remember which scores to relink if the user undoes the delete.
 * Returns the number of unlinked scores.
 */
export async function softDeleteConfig(configId: number): Promise<number> {
  return db.transaction('rw', db.game_configs, db.generic_scores, async () => {
    const row = await db.game_configs.get(configId);
    if (!row || row.deletedAt != null) return 0;
    const scoreIds = (await db.generic_scores.where('configId').equals(configId).primaryKeys()) as number[];
    await db.game_configs.update(configId, { deletedAt: Date.now(), deletedScoreIds: scoreIds });
    if (scoreIds.length > 0) {
      await db.generic_scores.where('id').anyOf(scoreIds).modify({ configId: UNLINKED_CONFIG_ID });
    }
    return scoreIds.length;
  });
}

/** Undo a soft delete: restore the config and relink every score it owned. */
export async function restoreConfig(configId: number): Promise<number> {
  return db.transaction('rw', db.game_configs, db.generic_scores, async () => {
    const row = await db.game_configs.get(configId);
    if (!row || row.deletedAt == null) return 0;
    const scoreIds = row.deletedScoreIds ?? [];
    if (scoreIds.length > 0) {
      await db.generic_scores.where('id').anyOf(scoreIds).modify({ configId });
    }
    await db.game_configs.update(configId, { deletedAt: null, deletedScoreIds: [] });
    return scoreIds.length;
  });
}

function parseConfigVersion(raw: unknown, fallback = 1): number {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw === 'string' && raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(1, Math.trunc(n)) : fallback;
}

export async function upsertConfig(gameName: string, configData: string, version: number): Promise<number> {
  return db.transaction('rw', db.game_configs, db.generic_scores, async () => {
    const existing = await db.game_configs.where('gameName').equals(gameName).first();
    if (!existing) return db.game_configs.add({ gameName, configData, configVersion: version });
    const patch: Partial<GameConfigRow> = {};
    // A config re-created/imported under a deleted name comes back as active,
    // relinking the scores the delete unlinked (same recovery path as Undo).
    if (existing.deletedAt != null) {
      const scoreIds = existing.deletedScoreIds ?? [];
      if (scoreIds.length > 0) {
        await db.generic_scores.where('id').anyOf(scoreIds).modify({ configId: existing.id! });
      }
      patch.deletedAt = null;
      patch.deletedScoreIds = [];
      patch.configData = configData;
      patch.configVersion = version;
    } else if (version > existing.configVersion) {
      patch.configData = configData;
      patch.configVersion = version;
    }
    if (Object.keys(patch).length > 0) await db.game_configs.update(existing.id!, patch);
    return existing.id!;
  });
}

/** Update an existing config's name, version, and JSON payload in place. */
export async function updateConfigDetails(
  id: number,
  gameName: string,
  configData: string,
  configVersion: number,
): Promise<void> {
  await db.game_configs.update(id, { gameName, configData, configVersion });
}

/** Result of a score save. Duplicate saves are skipped and return the existing row id. */
export interface SaveScoreResult {
  id: number;
  duplicate: boolean;
}

type NewScore = Omit<ScoreRow, 'id' | 'importTimestamp'> & {
  importTimestamp?: number;
  details: Array<Omit<ScoreDetailRow, 'detailId' | 'scoreId'>>;
};

/** Guard UI saves against a game config being removed in another tab. */
export async function saveFullScoreForActiveConfig(input: NewScore): Promise<SaveScoreResult> {
  return db.transaction('rw', db.game_configs, db.generic_scores, db.score_details, async () => {
    const config = await db.game_configs.get(input.configId);
    if (!config || config.deletedAt != null) throw new Error('This game config is no longer active.');
    return saveFullScore(input);
  });
}

export async function saveFullScore(input: NewScore): Promise<SaveScoreResult> {
  return db.transaction('rw', db.generic_scores, db.score_details, async () => {
    // P-09: the composite index makes a re-import lookup cheap. A score is the
    // same play when game, song, difficulty, and play time all match.
    const playTimestamp = finiteOr(input.playTimestamp, Date.now());
    const existing = await db.generic_scores
      .where('[configId+songTitle+difficultyName+difficultyVal]')
      .equals([input.configId, input.songTitle, input.difficultyName, input.difficultyVal])
      .filter((row) => row.playTimestamp === playTimestamp)
      .first();
    if (existing) return { id: existing.id!, duplicate: true };

    // Coerce numerics: a single NaN row used to poison whole graph polylines.
    const id = await db.generic_scores.add({
      ...input,
      difficultySortValue: finiteOr(input.difficultySortValue),
      totalScore: finiteOr(input.totalScore),
      maxCombo: finiteOr(input.maxCombo),
      accuracy: finiteOr(input.accuracy),
      playTimestamp,
      importTimestamp: finiteOr(input.importTimestamp, Date.now()),
    });
    if (input.details.length > 0) {
      await db.score_details.bulkAdd(input.details.map((d) => ({ ...d, scoreId: id })));
    }
    return { id, duplicate: false };
  });
}

/** One consistent read of every score, detail, and active config (P-08). */
export interface ScoreSnapshot {
  scores: FullScore[];
  configs: GameConfigRow[];
}

/**
 * Load the score tables once, inside a single read transaction, so consumers
 * share one snapshot instead of each scanning three tables independently.
 */
export async function readScoreSnapshot(): Promise<ScoreSnapshot> {
  return db.transaction('r', db.game_configs, db.generic_scores, db.score_details, async () => {
    const [scores, details, configs] = await Promise.all([
      db.generic_scores.orderBy('playTimestamp').reverse().toArray(),
      db.score_details.toArray(),
      listConfigs(),
    ]);
    const gameById = new Map(configs.map((c) => [c.id, c.gameName]));
    const detailsByScore = new Map<number, ScoreDetailRow[]>();
    for (const d of details) {
      const arr = detailsByScore.get(d.scoreId) ?? [];
      arr.push(d);
      detailsByScore.set(d.scoreId, arr);
    }
    return {
      scores: scores.map((score) => ({
        score,
        details: detailsByScore.get(score.id!) ?? [],
        gameName: gameById.get(score.configId) ?? 'Unknown',
      })),
      configs,
    };
  });
}

export async function fullScores(): Promise<FullScore[]> {
  return (await readScoreSnapshot()).scores;
}

export async function deleteScore(id: number): Promise<void> {
  await db.transaction('rw', db.generic_scores, db.score_details, async () => {
    await db.score_details.where('scoreId').equals(id).delete();
    await db.generic_scores.delete(id);
  });
}

/** Replace a score's columns + details (edit flow). Empty details omit those rows. */
export async function updateFullScore(
  id: number,
  patch: Partial<Omit<ScoreRow, 'id' | 'configId' | 'importTimestamp'>>,
  details: Array<Omit<ScoreDetailRow, 'detailId' | 'scoreId'>>,
): Promise<void> {
  const numericKeys = ['difficultySortValue', 'totalScore', 'maxCombo', 'accuracy', 'playTimestamp'] as const;
  const clean: Record<string, unknown> = { ...patch };
  for (const k of numericKeys) {
    if (k in clean) clean[k] = finiteOr(clean[k], k === 'playTimestamp' ? Date.now() : 0);
  }
  await db.transaction('rw', db.generic_scores, db.score_details, async () => {
    const cur = await db.generic_scores.get(id);
    if (cur) {
      const nextSong = typeof clean.songTitle === 'string' ? clean.songTitle : cur.songTitle;
      const nextDiffName = typeof clean.difficultyName === 'string' ? clean.difficultyName : cur.difficultyName;
      const nextDiffVal = typeof clean.difficultyVal === 'string' ? clean.difficultyVal : cur.difficultyVal;
      const nextPlayTs = typeof clean.playTimestamp === 'number' ? clean.playTimestamp : cur.playTimestamp;
      const dup = await db.generic_scores
        .where('[configId+songTitle+difficultyName+difficultyVal]')
        .equals([cur.configId, nextSong, nextDiffName, nextDiffVal])
        .filter((row) => row.id !== id && row.playTimestamp === nextPlayTs)
        .first();
      if (dup) throw new Error('Another play already exists for this chart at the same play time.');
    }
    await db.generic_scores.update(id, clean);
    await db.score_details.where('scoreId').equals(id).delete();
    if (details.length > 0) {
      await db.score_details.bulkAdd(details.map((d) => ({ ...d, scoreId: id })));
    }
  });
}

/** Scan stored scores for non-finite numerics / non-string text and fix them in place. */
export async function repairScores(): Promise<{ checked: number; fixed: number; notes: string[] }> {
  const scores = await db.generic_scores.toArray();
  let fixed = 0;
  const notes: string[] = [];
  for (const s of scores) {
    const patch: Record<string, unknown> = {};
    const problems: string[] = [];
    const fixNum = (key: 'totalScore' | 'maxCombo' | 'accuracy' | 'difficultySortValue' | 'playTimestamp' | 'importTimestamp', fallback: number) => {
      const v = (s as unknown as Record<string, unknown>)[key];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        patch[key] = fallback;
        problems.push(key);
      }
    };
    fixNum('totalScore', 0);
    fixNum('maxCombo', 0);
    fixNum('accuracy', 0);
    fixNum('difficultySortValue', 0);
    fixNum(
      'playTimestamp',
      typeof s.importTimestamp === 'number' && Number.isFinite(s.importTimestamp) ? s.importTimestamp : Date.now(),
    );
    fixNum('importTimestamp', Date.now());
    const fixText = (key: 'songTitle' | 'difficultyName' | 'difficultyVal' | 'playRank', fallback: string) => {
      if (typeof s[key] !== 'string') {
        patch[key] = fallback;
        problems.push(key);
      }
    };
    fixText('songTitle', 'Unknown');
    fixText('difficultyName', 'Unknown');
    fixText('difficultyVal', '');
    fixText('playRank', '');
    if (problems.length > 0 && s.id != null) {
      await db.generic_scores.update(s.id, patch);
      fixed++;
      if (notes.length < 5) notes.push(`#${s.id} (${s.songTitle ?? '?' }): fixed ${problems.join(', ')}`);
    }
  }
  return { checked: scores.length, fixed, notes };
}

/** Store (or clear with null) a game's logo image. */
export async function setGameIcon(configId: number, icon: Blob | null): Promise<void> {
  await db.game_configs.update(configId, { displayIcon: icon });
}

export async function clearAllData(): Promise<void> {
  await db.transaction('rw', db.generic_scores, db.score_details, async () => {
    await db.score_details.clear();
    await db.generic_scores.clear();
  });
}

// ---- JSON / CSV export-import (byte-compatible with Android DataManager) ----

/** Android ExportData shape (nested). Legacy web exports used a flat shape — import accepts both. */
export interface ExportGameConfig {
  gameName: string;
  configData: string;
  configVersion: number;
}

export interface ExportPayload {
  /** Envelope version: 2 adds gameConfigs[] so a backup restores on a fresh profile. */
  schemaVersion: number;
  exportTimestamp: number;
  gameConfigs: ExportGameConfig[];
  scores: Array<{
    genericScore: {
      songTitle: string;
      difficultyName: string;
      difficultyVal: string;
      difficultySortValue: number;
      totalScore: number;
      maxCombo: number;
      accuracy: number;
      playRank: string;
      playTimestamp: number;
      importTimestamp: number;
    };
    details: Array<{ key: string; value: string; category: string }>;
    gameName: string;
  }>;
}

export async function exportToJson(): Promise<string> {
  const [{ scores: full }, allConfigs] = await Promise.all([readScoreSnapshot(), db.game_configs.toArray()]);
  const allNames = new Map(allConfigs.map((c) => [c.id, c.gameName]));
  const activeConfigs = allConfigs.filter((c) => c.deletedAt == null);
  const payload: ExportPayload = {
    schemaVersion: 2,
    exportTimestamp: Date.now(),
    gameConfigs: activeConfigs.map((c) => ({
      gameName: c.gameName,
      configData: c.configData,
      configVersion: c.configVersion,
    })),
    scores: full.map((f) => ({
      genericScore: {
        songTitle: f.score.songTitle,
        difficultyName: f.score.difficultyName,
        difficultyVal: f.score.difficultyVal,
        difficultySortValue: f.score.difficultySortValue,
        totalScore: f.score.totalScore,
        maxCombo: f.score.maxCombo,
        accuracy: f.score.accuracy,
        playRank: f.score.playRank,
        playTimestamp: f.score.playTimestamp,
        importTimestamp: f.score.importTimestamp,
      },
      details: f.details.map((d) => ({ key: d.key, value: d.value, category: d.category })),
      gameName: f.gameName !== 'Unknown' ? f.gameName : (allNames.get(f.score.configId) ?? f.gameName),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export interface ImportReport {
  imported: number;
  skipped: number;
  skippedGames: string[];
  /** Scores already present (same game, song, difficulty, and play time). */
  duplicates: number;
  /** Game configs created or updated from the backup envelope. */
  configsImported: number;
}

/** Android parity: scores whose game has no local config are SKIPPED (never stub-created). */
export async function importFromJson(json: string): Promise<ImportReport> {
  const raw: unknown = JSON.parse(json);
  if (!raw || typeof raw !== 'object' || !('scores' in raw) || !Array.isArray(raw.scores)) {
    throw new Error('Invalid Ritsu JSON export');
  }
  return db.transaction('rw', db.game_configs, db.generic_scores, db.score_details, () => restoreBackup(raw));
}

function parseImportTimestamp(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum >= 0) return asNum;
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

async function restoreBackup(payload: object): Promise<ImportReport> {
  const raw = payload as {
    scores: unknown[];
    gameConfigs?: unknown;
  };

  // Schema v2: restore configs first so every score can resolve its game on a
  // fresh profile. Older payloads (no gameConfigs) keep the Android behavior.
  const configList = Array.isArray(raw.gameConfigs) ? raw.gameConfigs : [];
  let configsImported = 0;
  for (const entry of configList) {
    if (!entry || typeof entry !== 'object') continue;
    const c = entry as Partial<ExportGameConfig>;
    const gameName = typeof c.gameName === 'string' ? c.gameName.trim() : '';
    const configData = typeof c.configData === 'string' ? c.configData : '';
    if (!gameName || !configData) continue;
    const validated = validateGameConfigJson(configData);
    if (!validated.config || validated.errors.length > 0) continue;
    const version = parseConfigVersion(c.configVersion, validated.config.configVersion ?? 1);
    const existing = await db.game_configs.where('gameName').equals(gameName).first();
    const shouldCount = !existing || existing.deletedAt != null || version > existing.configVersion;
    await upsertConfig(gameName, JSON.stringify(validated.config), version);
    if (shouldCount) configsImported++;
  }

  const configs = await listConfigs();
  const idByGame = new Map(configs.map((c) => [c.gameName, c.id!]));
  let imported = 0;
  let duplicates = 0;
  const skippedGames = new Set<string>();
  for (const [index, s] of raw.scores.entries()) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error(`Invalid score at row ${index + 1}`);
    // Android nested shape, or legacy flat web shape.
    const nested = s as unknown as ExportPayload['scores'][number];
    const flat = s as unknown as ScoreRow & { details?: ScoreDetailRow[]; gameName?: string };
    const rawGameName = nested.gameName ?? flat.gameName ?? '';
    const gameName = typeof rawGameName === 'string' ? rawGameName.trim() : '';
    const g = (nested.genericScore ?? flat) as ExportPayload['scores'][number]['genericScore'];
    const configId = idByGame.get(gameName);
    if (configId == null) {
      if (gameName) skippedGames.add(gameName);
      continue;
    }
    const details = (nested.details ?? flat.details ?? []) as Array<{ key?: unknown; value?: unknown; category?: unknown }>;
    if (!Array.isArray(details) || details.some((d) => !d || typeof d !== 'object' || Array.isArray(d))) {
      throw new Error(`Invalid score details at row ${index + 1}`);
    }
    const saved = await saveFullScore({
      configId,
      songTitle: String(g.songTitle ?? 'Unknown'),
      difficultyName: String(g.difficultyName ?? 'Unknown'),
      difficultyVal: String(g.difficultyVal ?? ''),
      difficultySortValue: Number(g.difficultySortValue) || 0,
      totalScore: Number(g.totalScore) || 0,
      maxCombo: Number(g.maxCombo) || 0,
      accuracy: Number(g.accuracy) || 0,
      playRank: String(g.playRank ?? ''),
      playTimestamp: parseImportTimestamp(g.playTimestamp),
      importTimestamp: Number.isFinite(Number(g.importTimestamp)) && Number(g.importTimestamp) > 0 ? Number(g.importTimestamp) : undefined,
      details: details.map((d) => ({
        key: String(d.key ?? ''),
        value: String(d.value ?? ''),
        category: String(d.category ?? ''),
      })),
    });
    if (saved.duplicate) duplicates++;
    else imported++;
  }
  return { imported, skipped: skippedGames.size, skippedGames: [...skippedGames], duplicates, configsImported };
}

function csvCell(v: string | number): string {
  return `"${String(v).replace(/"/g, '""')}"`;
}

/** Android CsvData parity: local `yyyy-MM-dd HH:mm:ss`, `Accuracy%`, `key: value; …`, all cells quoted. */
function csvDate(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export async function exportToCsv(): Promise<string> {
  const full = await fullScores();
  const header = 'Game,Date,Song,Difficulty,Level,Score,Combo,Accuracy,Rank,Details';
  const lines = full.map((f) =>
    [
      f.gameName,
      csvDate(f.score.playTimestamp),
      f.score.songTitle,
      f.score.difficultyName,
      f.score.difficultyVal,
      f.score.totalScore,
      f.score.maxCombo,
      `${f.score.accuracy}%`,
      f.score.playRank,
      f.details.map((d) => `${d.key}: ${d.value}`).join('; '),
    ]
      .map(csvCell)
      .join(','),
  );
  return [header, ...lines].join('\n');
}

export function downloadFile(name: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
