/**
 * What the page says about a county for a given media: scoring, the verdict,
 * the band and model notes, and which group each course lands in.
 *
 * Nothing here touches the DOM, so the test suite runs it directly.
 */

import { countyName } from '../data/counties.js';
import type { AdmissionRow, Filiera } from '../data/schema.js';
import {
  chanceBand,
  predict,
  specKey,
  Z_80,
  type FittedModel,
  type Prediction,
} from '../model/predict.js';
import { fmt, fold, nSpec } from './text.js';

export interface Scored {
  readonly row: AdmissionRow;
  readonly prediction: Prediction;
  /** Sort key: the probability, with the special cases pushed to the ends. */
  readonly rank: number;
}

export function score(
  model: FittedModel,
  rows: readonly AdmissionRow[],
  media: number | null,
  mediaSd: number,
): Scored[] {
  return rows.map((row) => {
    const prediction = predict(model, specKey(row), media, mediaSd);
    const rank =
      prediction.kind === 'estimate'
        ? prediction.probability
        : prediction.kind === 'open'
          ? -0.5 // historical vacancies have no numeric admission probability
          : -1; // an aptitude exam decides it, or there is no history
    return { row, prediction, rank };
  });
}

/** The verdict under the media field: a headline and its qualifying line. */
export function verdictCopy(
  model: FittedModel,
  scored: readonly Scored[],
  media: number | null,
  mediaIsEstimated: boolean,
): { readonly verdict: string; readonly sub: string } {
  const county = countyName(model.county);
  // Vocational specializations are left out of both sides of the count: an
  // aptitude exam decides them, so a media neither clears nor misses them.
  const answerable = scored.filter((s) => s.prediction.kind === 'estimate');
  const vacancies = scored.filter((s) => s.prediction.kind === 'open').length;
  const total = answerable.length;
  const aside = scored.filter((s) => s.prediction.kind === 'unavailable').length;
  const clears = answerable.filter((s) => s.rank >= 0.5).length;
  const tight = scored.filter(
    (s) => s.prediction.kind === 'estimate' && chanceBand(s.prediction.probability) === 'incert',
  ).length;

  if (media === null) {
    return {
      verdict: 'Scrie media de admitere.',
      sub:
        `${nSpec(total)} în ${county}, fiecare cu pragul din ${model.baseYear} și cu ` +
        `intervalul în care se poate muta până în ${model.targetYear}.`,
    };
  }
  const parts = [
    tight === 0
      ? 'Nicio specializare nu cade în zona incertă la această medie.'
      : tight === 1
        ? 'La una singură diferența e mai mică decât se mișcă pragurile de la un an la altul, așa că răspunsul rămâne „incert”.'
        : `La ${tight} dintre ele diferența e mai mică decât se mișcă pragurile de la un an la altul, așa că răspunsul rămâne „incert”.`,
  ];
  if (aside === 1) {
    parts.push('Încă una nu are o estimare de prag și nu se socotește aici.');
  } else if (aside > 1) {
    parts.push(`Alte ${aside} nu au o estimare de prag și nu se socotesc aici.`);
  }
  if (vacancies > 0) parts.push(`${vacancies} specializări au avut locuri neocupate; nu sunt incluse în numărul pragurilor estimate.`);
  if (mediaIsEstimated) {
    parts.push('Media e estimată din note, iar incertitudinea ei intră în fiecare șansă.');
  }
  return {
    verdict:
      clears === 0
        ? `Cu ${fmt(media)}, nu ești peste niciunul dintre pragurile estimate din ${county}.`
        : `Cu ${fmt(media)}, ești peste pragul estimat la ${clears} din ${nSpec(total)} din ${county}.`,
    sub: parts.join(' '),
  };
}

/** The line under the ruler: what a tick is, the years, and the band width. */
export function epochCopy(model: FittedModel, scored: readonly Scored[]): string {
  // The band is as wide as cutoffs at that level have moved, so it differs
  // from course to course; the header gives the range across the county.
  const countyWidth = model.sd * Z_80;
  const widths = scored.flatMap((s) =>
    s.prediction.kind === 'estimate' ? [s.prediction.sd * Z_80] : []);
  const narrowest = (widths.length > 0 ? Math.min(...widths) : countyWidth).toFixed(2);
  const widest = (widths.length > 0 ? Math.max(...widths) : countyWidth).toFixed(2);
  return (
    `fiecare liniuță = un prag · praguri ${model.baseYear} → estimare ${model.targetYear} · ` +
    `bandă orientativă ±${narrowest === widest ? narrowest : `${narrowest}–${widest}`}`
  );
}

/** The "how sure is it" note: what the band rests on and how it has scored. */
export function modelNoteCopy(model: FittedModel): string {
  return (
    `Banda pentru ${model.targetYear} arată intervalul de 80% presupus de model, nu o precizie verificată. ` +
    (model.evidence === 'estimated'
      ? 'Lățimea este estimată din variațiile istorice. '
      : 'Istoricul este scurt, așa că banda nu coboară sub variația măsurată între 2025 și 2026 ' +
        'la specializări cu praguri apropiate: pragurile mici s-au mișcat mult mai mult decât cele mari. ' +
        'Pe 1.504 specializări din 2026, folosind doar date din 2025, 81,72% dintre praguri au fost ' +
        'în această bandă (46,68% înainte de ajustare). Lățimea a fost măsurată pe același an, ' +
        'deci cifra nu este o validare independentă; aceasta va veni cu rezultatele din 2027. ') +
    'Etichetele sunt orientative, nu garanții de admitere.'
  );
}

/** Courses that pass the filiera chip and the search box. */
export function filterScored(
  scored: readonly Scored[],
  filiera: Filiera | 'toate',
  search: string,
): Scored[] {
  const needle = fold(search.trim());
  return scored.filter(({ row }) => {
    if (filiera !== 'toate' && row.filiera !== filiera) return false;
    if (needle === '') return true;
    return fold(`${row.schoolName} ${row.specLabel} ${row.profile}`).includes(needle);
  });
}

export const GROUP_KEYS = ['above', 'open', 'below', 'aside'] as const;
export type GroupKey = (typeof GROUP_KEYS)[number];

/** Sort courses into the four groups of the list, each in its reading order. */
export function bucketScored(
  visible: readonly Scored[],
  media: number | null,
): Record<GroupKey, Scored[]> {
  const buckets: Record<GroupKey, Scored[]> = { above: [], open: [], below: [], aside: [] };
  for (const s of visible) {
    if (s.prediction.kind === 'unavailable') buckets.aside.push(s);
    else if (s.prediction.kind === 'open') buckets.open.push(s);
    else if (media === null || s.rank >= 0.5) buckets.above.push(s);
    else buckets.below.push(s);
  }

  // Inside a group, order by the cutoff rather than by the probability: the
  // question at the top of the list is "what is the best place I can still
  // get into", and under it "what did I just miss".
  const byName = (a: Scored, b: Scored): number =>
    a.row.schoolName.localeCompare(b.row.schoolName, 'ro');
  const cutoff = (s: Scored): number => (s.prediction.kind === 'estimate' ? s.prediction.cutoff : -1);
  buckets.above.sort((a, b) => cutoff(b) - cutoff(a) || byName(a, b));
  buckets.below.sort((a, b) => cutoff(a) - cutoff(b) || byName(a, b));
  buckets.open.sort((a, b) => (b.row.seats ?? 0) - (a.row.seats ?? 0) || byName(a, b));
  buckets.aside.sort(byName);
  return buckets;
}

/** Heading and note for each group. */
export function groupCopy(
  model: FittedModel,
  media: number | null,
): Record<GroupKey, { readonly heading: string; readonly note: string }> {
  return {
    above: {
      heading: media === null ? `Specializările din ${countyName(model.county)}` : 'Aici ai șanse',
      note:
        media === null
          ? `Ordonate după pragul din ${model.baseYear}, de la cel mai greu de atins.`
          : 'Cele mai greu de atins primele — acolo ai cel mai puțin loc de greșeală. ' +
            'Cu cât bara e plină mai mult, cu atât marja e mai mare.',
    },
    open: {
      heading: `Aici n-a fost prag în ${model.baseYear}`,
      note: 'Au rămas locuri neocupate în anul de referință. Nu estimăm o probabilitate: cererea și oferta se pot schimba.',
    },
    below: {
      heading: 'Aici pragul e peste media ta',
      note:
        'Începe cu cele la care ai fost cel mai aproape. Pragurile se mai duc și în jos ' +
        'de la un an la altul, iar bara arată cât ar trebui să scadă.',
    },
    aside: {
      heading: 'Nu se decide doar din medie',
      note: 'Filiera vocațională intră pe probă de aptitudini, iar o specializare nouă nu are prag anterior.',
    },
  };
}

/** The year a child now in `grade` sits the exam, given the newest data year. */
export function targetYear(latestYear: number, grade: number, today: Date): number {
  const nextExam = today.getFullYear() + (today.getMonth() >= 8 ? 1 : 0);
  return Math.max(latestYear + 1, nextExam) + 8 - grade;
}
