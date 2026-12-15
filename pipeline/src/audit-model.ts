/**
 * Offline audit of the admission model against official outcomes.
 *
 * Scores a 2025-only fit on 2026 three ways: without the empirical spread
 * floor, with the published floor (measured on these same outcomes, so an
 * in-sample figure), and with a floor refitted for each county from the other
 * counties only. Also prints the floor table as TypeScript for
 * `app/src/model/calibration.ts`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PUBLIC_DATA_DIR } from './paths.js';
import { assertCountyDataset } from './schema.js';
import {
  empiricalSpread, fitCutoffModel, fitSpreadKnots, matchedChanges, predictiveSd, spreadAt, Z_80,
  type CutoffChange, type FittedModel,
} from './model.js';

const BASE_YEAR = 2025;
const OUTCOME_YEAR = 2026;

const counties = readdirSync(join(PUBLIC_DATA_DIR, String(BASE_YEAR)))
  .filter((file) => file.endsWith('.json'))
  .sort()
  .map((file) => {
    const load = (year: number) => assertCountyDataset(
      JSON.parse(readFileSync(join(PUBLIC_DATA_DIR, String(year), file), 'utf8')),
    );
    const before = load(BASE_YEAR);
    const after = load(OUTCOME_YEAR);
    if (before.provenance !== 'official' || after.provenance !== 'official') {
      throw new Error('Real-data audit requires official history');
    }
    return { before, after, changes: matchedChanges(before, after) };
  });

const covered = (model: FittedModel, changes: readonly CutoffChange[]): number =>
  changes.filter((c) => Math.abs(c.delta) <= Z_80 * predictiveSd(model, c.base)).length;

const totals = { matched: 0, absoluteError: 0, noFloor: 0, inSample: 0, heldOut: 0 };
const reports = counties.map(({ before, after, changes }, index) => {
  // Never fit on the outcome: the scored forecasts see the base year only.
  const others = counties.filter((_, i) => i !== index).flatMap((county) => county.changes);
  const heldOutKnots = fitSpreadKnots(others);
  const scores = {
    noFloor: covered(fitCutoffModel([before], after.year), changes),
    inSample: covered(fitCutoffModel([before], after.year, { spreadFloor: empiricalSpread }), changes),
    heldOut: covered(
      fitCutoffModel([before], after.year, { spreadFloor: (cutoff) => spreadAt(heldOutKnots, cutoff) }),
      changes,
    ),
  };
  totals.matched += changes.length;
  totals.absoluteError += changes.reduce((sum, c) => sum + Math.abs(c.delta), 0);
  totals.noFloor += scores.noFloor;
  totals.inSample += scores.inSample;
  totals.heldOut += scores.heldOut;
  const next = fitCutoffModel([before, after], OUTCOME_YEAR + 1, { spreadFloor: empiricalSpread });
  return {
    county: before.county,
    matched: changes.length,
    coverage: changes.length ? scores.inSample / changes.length : null,
    heldOutCoverage: changes.length ? scores.heldOut / changes.length : null,
    nextYearCountySd: next.sd,
    observedShift: next.observedShifts[0]?.shift ?? null,
  };
});

const knots = fitSpreadKnots(counties.flatMap((county) => county.changes));
console.log(JSON.stringify({
  description:
    `${BASE_YEAR}-only fit scored on matched, filled ${OUTCOME_YEAR} courses. ` +
    'The floor is measured on these outcomes; heldOut refits it without the scored county. ' +
    'Counties share one national shock, so neither figure is an independent later year.',
  counties: reports.length,
  matched: totals.matched,
  meanAbsoluteError: totals.absoluteError / totals.matched,
  coverageWithoutFloor: totals.noFloor / totals.matched,
  coverageInSample: totals.inSample / totals.matched,
  coverageHeldOutCounty: totals.heldOut / totals.matched,
  reports,
}, null, 2));
console.log('\nexport const SPREAD_KNOTS: readonly SpreadKnot[] = [');
for (const knot of knots) console.log(`  { cutoff: ${knot.cutoff}, sd: ${knot.sd} },`);
console.log('];');
