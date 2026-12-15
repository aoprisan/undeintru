/**
 * Empirical spread floor for short histories.
 *
 * With one or two real seasons the county fit rests on priors, and the first
 * real audit showed how badly: a 2025-only forecast put 46.68% of 2026 cutoffs
 * inside its nominal 80% interval. The same audit showed why a single width
 * cannot work. How far a cutoff moves depends on where it sits: courses that
 * closed above 9.50 moved by about 0.3 at most in four cases out of five,
 * courses that closed below 8.00 by about 1.35.
 *
 * So the floor is a function of the base cutoff. For each band of base cutoffs
 * it is the width that would have contained 80% of the observed one-year
 * changes, measured about zero because the forecast assumes no drift, and
 * expressed as the standard deviation of the normal the model predicts with.
 *
 * This is a measurement of one transition, 2025 to 2026, pooled over every
 * county. All counties shared that year's national exam, so it is one draw of
 * the shared shock, not 42. It is a floor, never a ceiling: a county whose own
 * history is wider keeps its own width. Refit it when a new season is
 * published (`just model-audit` prints the table).
 */

import type { CountyDataset } from '../data/schema.js';
import { hasVacancies, uniqueCourses, Z_80 } from './predict.js';

/** One observed year-over-year change of a competitive cutoff. */
export interface CutoffChange {
  /** The earlier year's cutoff, which is the forecast for the later year. */
  readonly base: number;
  /** Later cutoff minus earlier cutoff. */
  readonly delta: number;
}

/** The floor at one base cutoff; between knots it is interpolated linearly. */
export interface SpreadKnot {
  readonly cutoff: number;
  readonly sd: number;
}

/**
 * Bands of base cutoff, as [lower bound, upper bound, knot position]. Below
 * 8.00 the observed spread is flat within sampling noise, so it is one band.
 */
const BANDS: readonly (readonly [number, number, number])[] = [
  [1, 8, 7.75],
  [8, 8.5, 8.25],
  [8.5, 9, 8.75],
  [9, 9.5, 9.25],
  [9.5, 10.01, 9.75],
];

/** Fewer changes than this in a band cannot locate its 80th percentile. */
const MIN_BAND_SIZE = 20;

/**
 * Changes between two consecutive seasons of one county, for courses that
 * filled in both. Matching follows the model: actual course identity, with
 * ambiguous, vocational, vacant and cutoff-less courses left out.
 */
export function matchedChanges(before: CountyDataset, after: CountyDataset): CutoffChange[] {
  const outcomes = uniqueCourses(after.rows);
  const changes: CutoffChange[] = [];
  for (const [identity, row] of uniqueCourses(before.rows)) {
    const outcome = outcomes.get(identity);
    if (!outcome || outcome.lastMedia === null || row.lastMedia === null) continue;
    if (outcome.vocational || row.vocational) continue;
    if (hasVacancies(outcome) || hasVacancies(row)) continue;
    changes.push({ base: row.lastMedia, delta: outcome.lastMedia - row.lastMedia });
  }
  return changes;
}

/**
 * Measure the floor from observed changes.
 *
 * @throws RangeError when a band holds too few changes to measure.
 */
export function fitSpreadKnots(changes: readonly CutoffChange[]): SpreadKnot[] {
  const knots = BANDS.map(([lower, upper, cutoff]) => {
    const sizes = changes
      .filter((change) => change.base >= lower && change.base < upper)
      .map((change) => Math.abs(change.delta))
      .sort((a, b) => a - b);
    const width = sizes[Math.ceil(0.8 * sizes.length) - 1];
    if (sizes.length < MIN_BAND_SIZE || width === undefined) {
      throw new RangeError(`only ${sizes.length} changes with a base cutoff in [${lower}, ${upper})`);
    }
    return { cutoff, sd: width / Z_80 };
  });
  // A band that happens to look quieter than the one above it is sampling
  // noise, not evidence; never let the floor rise with the cutoff.
  for (let i = knots.length - 2; i >= 0; i -= 1) {
    const here = knots[i];
    const above = knots[i + 1];
    if (here && above && here.sd < above.sd) knots[i] = { cutoff: here.cutoff, sd: above.sd };
  }
  return knots.map((knot) => ({ cutoff: knot.cutoff, sd: Math.round(knot.sd * 100) / 100 }));
}

/** The floor at a base cutoff: linear between knots, constant beyond them. */
export function spreadAt(knots: readonly SpreadKnot[], cutoff: number): number {
  const first = knots[0];
  if (!first) throw new RangeError('no spread knots');
  if (cutoff <= first.cutoff) return first.sd;
  for (let i = 1; i < knots.length; i += 1) {
    const lower = knots[i - 1];
    const upper = knots[i];
    if (!lower || !upper || cutoff > upper.cutoff) continue;
    const t = (cutoff - lower.cutoff) / (upper.cutoff - lower.cutoff);
    return lower.sd + t * (upper.sd - lower.sd);
  }
  return knots[knots.length - 1]?.sd ?? first.sd;
}

/**
 * Measured on 1,504 official 2025 to 2026 changes across all 42 counties.
 * A test recomputes this table from the published data.
 */
export const SPREAD_KNOTS: readonly SpreadKnot[] = [
  { cutoff: 7.75, sd: 1.05 },
  { cutoff: 8.25, sd: 0.66 },
  { cutoff: 8.75, sd: 0.48 },
  { cutoff: 9.25, sd: 0.31 },
  { cutoff: 9.75, sd: 0.23 },
];

/** The published floor, in the shape `fitCutoffModel` takes. */
export const empiricalSpread = (cutoff: number): number => spreadAt(SPREAD_KNOTS, cutoff);
