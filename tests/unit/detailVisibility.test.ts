import { describe, expect, it } from 'vitest';
import type { GameConfigData } from '../../src/lib/config/types.ts';
import {
  booleanFieldKeys,
  filterDetailsByConfig,
  getAchievementLabels,
  isSentinelLevel,
} from '../../src/lib/config/types.ts';

const CONFIG: GameConfigData = {
  gameName: 'Boolean Game',
  misc: [
    { key: 'fullCombo', label: 'Full Combo', type: 'boolean' },
    { key: 'cleared', label: 'Cleared', type: 'boolean' },
    { key: 'allPerfect', label: 'All Perfect', type: 'boolean' },
    { key: 'mode', label: 'Mode', type: 'text' },
  ],
};

const DETAILS = [
  { key: 'fullCombo', value: 'true', category: 'Misc' },
  { key: 'cleared', value: 'false', category: 'Misc' },
  { key: 'mode', value: 'Hard', category: 'Misc' },
  { key: 'removedField', value: 'x', category: 'Misc' },
];

describe('P-13 boolean misc details', () => {
  it('renders true as Yes, false as No, and a missing boolean as a dash', () => {
    const visible = filterDetailsByConfig(CONFIG, DETAILS);
    expect(visible.misc.map((m) => [m.key, m.display])).toEqual([
      ['fullCombo', 'Yes'],
      ['cleared', 'No'],
      ['mode', 'Hard'],
      ['allPerfect', '—'],
    ]);
  });

  it('keeps explicit false values instead of filtering them out', () => {
    const visible = filterDetailsByConfig(CONFIG, DETAILS);
    expect(visible.misc.find((m) => m.key === 'cleared')?.value).toBe('false');
  });

  it('leaves raw misc values alone when no config is loaded', () => {
    const visible = filterDetailsByConfig(null, DETAILS);
    expect(visible.misc.map((m) => [m.key, m.display])).toEqual([
      ['fullCombo', 'true'],
      ['cleared', 'false'],
      ['mode', 'Hard'],
      ['removedField', 'x'],
    ]);
  });

  it('flags boolean fields in metrics/judgments and extracts achievements across all categories', () => {
    const cfg: GameConfigData = {
      gameName: 'Cross Category',
      judgments: [{ key: 'fcJudge', label: 'FC Judge', shortLabel: 'FCJ', type: 'boolean' }],
      metrics: [
        { key: 'apMetric', label: 'All Perfect', shortLabel: 'AP', type: 'boolean' },
        { key: 'pp', label: 'PP', type: 'number' },
      ],
      misc: [{ key: 'clearMisc', label: 'Clear', type: 'boolean' }],
    };
    const details = [
      { key: 'fcJudge', value: 'true', category: 'Judgment' },
      { key: 'apMetric', value: 'true', category: 'Metric' },
      { key: 'pp', value: '120', category: 'Metric' },
      { key: 'clearMisc', value: 'false', category: 'Misc' },
    ];
    const boolKeys = booleanFieldKeys(cfg);
    expect(boolKeys.has('apMetric')).toBe(true);
    expect(boolKeys.has('pp')).toBe(false);
    expect(filterDetailsByConfig(cfg, details).metrics.find((m) => m.key === 'apMetric')?.display).toBe('Yes');
    expect(getAchievementLabels(cfg, details, true)).toEqual(['FCJ', 'AP']);
    expect(getAchievementLabels(cfg, details, false)).toEqual(['FC Judge', 'All Perfect']);
    expect(isSentinelLevel('0')).toBe(true);
    expect(isSentinelLevel('0.0')).toBe(true);
    expect(isSentinelLevel('12')).toBe(false);
  });
});
