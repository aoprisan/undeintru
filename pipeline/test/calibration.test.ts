import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateHistory } from '../src/mock/generate.js';
import {
  empiricalSpread, fitCutoffModel, fitSpreadKnots, matchedChanges, predict, predictiveSd,
  specKey, spreadAt, SPREAD_KNOTS, Z_80,
  type CutoffChange,
} from '../src/model.js';
import { PUBLIC_DATA_DIR } from '../src/paths.js';
import { assertCountyDataset } from '../src/schema.js';
import type { CountyDataset } from '../src/schema.js';

const load = (year: number, file: string): CountyDataset => assertCountyDataset(
  JSON.parse(readFileSync(join(PUBLIC_DATA_DIR, String(year), file), 'utf8')),
);
const counties = readdirSync(join(PUBLIC_DATA_DIR, '2025'))
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => {
    const before = load(2025, file);
    return { before, changes: matchedChanges(before, load(2026, file)) };
  });
const allChanges = counties.flatMap((county) => county.changes);

/** Share of changes inside the 80% band of a 2025-only forecast. */
function coverage(
  before: CountyDataset,
  changes: readonly CutoffChange[],
  spreadFloor?: (cutoff: number) => number,
): number {
  const model = fitCutoffModel([before], 2026, spreadFloor ? { spreadFloor } : {});
  return changes.filter((c) => Math.abs(c.delta) <= Z_80 * predictiveSd(model, c.base)).length;
}

describe('empirical spread floor', () => {
  it('publishes the table measured on the official 2025 to 2026 changes', () => {
    expect(allChanges).toHaveLength(1504);
    expect(fitSpreadKnots(allChanges)).toEqual(SPREAD_KNOTS);
  });

  it('never rises with the cutoff and interpolates between knots', () => {
    for (let cutoff = 1; cutoff < 10; cutoff += 0.05) {
      expect(empiricalSpread(cutoff)).toBeGreaterThanOrEqual(empiricalSpread(cutoff + 0.05));
    }
    expect(empiricalSpread(3)).toBe(1.05);
    expect(empiricalSpread(10)).toBe(0.23);
    expect(empiricalSpread(8.5)).toBeCloseTo((0.66 + 0.48) / 2, 12);
  });

  it('keeps a noisier upper band from lowering the floor beneath it', () => {
    const band = (base: number, size: number): CutoffChange[] =>
      Array.from({ length: 30 }, () => ({ base, delta: size }));
    const knots = fitSpreadKnots([
      ...band(7, 0.2), ...band(8.2, 0.2), ...band(8.7, 0.2), ...band(9.2, 0.9), ...band(9.7, 0.1),
    ]);
    expect(knots.map((knot) => knot.sd)).toEqual([0.7, 0.7, 0.7, 0.7, 0.08]);
  });

  it('refuses to measure a band from a handful of changes', () => {
    expect(() => fitSpreadKnots(allChanges.filter((change) => change.base < 9.5))).toThrow(RangeError);
    expect(() => spreadAt([], 8)).toThrow(RangeError);
  });

  it('brings real 2026 coverage of a 2025-only forecast close to nominal', () => {
    let bare = 0;
    let inSample = 0;
    let heldOut = 0;
    counties.forEach(({ before, changes }, index) => {
      // Refit the floor without the scored county's own outcomes.
      const knots = fitSpreadKnots(counties.filter((_, i) => i !== index).flatMap((c) => c.changes));
      bare += coverage(before, changes);
      inSample += coverage(before, changes, empiricalSpread);
      heldOut += coverage(before, changes, (cutoff) => spreadAt(knots, cutoff));
    });
    expect(bare / allChanges.length).toBeCloseTo(0.4668, 4);
    expect(inSample / allChanges.length).toBeCloseTo(0.8172, 4);
    expect(heldOut / allChanges.length).toBeCloseTo(0.8105, 4);
  });

  it('widens each course by its own level, over the forecast horizon', () => {
    const { before } = counties.find((county) => county.before.county === 'SB')!;
    const model = fitCutoffModel([before], 2026, { spreadFloor: empiricalSpread });
    const later = fitCutoffModel([before], 2029, { spreadFloor: empiricalSpread });
    expect(model.evidence).toBe('prior');
    expect(predictiveSd(model, 7)).toBe(1.05);
    expect(predictiveSd(later, 7)).toBeCloseTo(2.1, 12);
    // Above the top knot the floor (0.23) is below the county prior, which stands.
    expect(predictiveSd(model, 9.9)).toBe(model.sd);

    const row = before.rows.find((r) => r.lastMedia !== null && r.lastMedia < 7.5 &&
      !r.vocational && r.occupiedSeats === r.seats)!;
    const result = predict(model, specKey(row), null);
    if (result.kind !== 'estimate') throw new Error('Expected estimate');
    expect(result.sd).toBe(1.05);
    expect(result.interval[1] - result.interval[0]).toBeCloseTo(2 * Z_80 * 1.05, 12);
  });

  it('leaves a forecast alone without a floor or once history sets the spread', () => {
    const { before } = counties[0]!;
    expect(predictiveSd(fitCutoffModel([before], 2026), 7)).toBe(fitCutoffModel([before], 2026).sd);

    const { datasets } = generateHistory({ seed: 11, county: 'SB', years: [2023, 2024, 2025, 2026, 2027] });
    const long = fitCutoffModel(datasets, 2028, { spreadFloor: empiricalSpread });
    expect(long.evidence).toBe('estimated');
    expect(predictiveSd(long, 7)).toBe(long.sd);
  });
});
