import { expect, it } from 'vitest';
import { chartPath } from '../../src/lib/chartRoute.ts';

it('round-trips a chart title with reserved characters and an empty level', () => {
  const path = chartPath({
    configId: 42,
    songTitle: '100% / 月? #& + %2F',
    difficultyName: 'EX+ / S',
    difficultyVal: '',
  });
  const url = new URL(path, 'https://example.test');
  expect(url.pathname).toBe('/chart/42');
  expect([...url.searchParams]).toEqual([
    ['song', '100% / 月? #& + %2F'],
    ['diff', 'EX+ / S'],
    ['val', ''],
  ]);
});
