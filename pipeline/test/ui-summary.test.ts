import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  bucketScored, epochCopy, filterScored, groupCopy, modelNoteCopy, score, targetYear, verdictCopy,
} from '../../app/src/ui/summary.js';
import { fold, initialCounty, nSpec, schoolDisplayName } from '../../app/src/ui/text.js';
import { empiricalSpread, fitCutoffModel } from '../src/model.js';
import { PUBLIC_DATA_DIR } from '../src/paths.js';
import { assertCountyDataset } from '../src/schema.js';

const load = (year: number) => assertCountyDataset(
  JSON.parse(readFileSync(join(PUBLIC_DATA_DIR, String(year), 'SB.json'), 'utf8')),
);
const history = [load(2025), load(2026)];
const latest = history[1]!;
const model = fitCutoffModel(history, 2027, { spreadFloor: empiricalSpread });

describe('wording helpers', () => {
  it('counts specializations the Romanian way', () => {
    expect(nSpec(1)).toBe('1 specializare');
    expect(nSpec(19)).toBe('19 specializări');
    expect(nSpec(20)).toBe('20 de specializări');
    expect(nSpec(101)).toBe('101 specializări');
    expect(nSpec(120)).toBe('120 de specializări');
  });

  it('folds diacritics in both comma and cedilla forms', () => {
    expect(fold('Științe')).toBe('stiinte');
    expect(fold('ŞTIINŢE')).toBe('stiinte');
    expect(fold('Română')).toBe('romana');
  });
});

describe('admission year', () => {
  it('follows the school year and the grade', () => {
    // Before September the next exam is this calendar year's.
    expect(targetYear(2026, 8, new Date(2027, 2, 1))).toBe(2027);
    expect(targetYear(2026, 8, new Date(2027, 8, 1))).toBe(2028);
    expect(targetYear(2026, 5, new Date(2027, 2, 1))).toBe(2030);
    // Never a year the data already covers.
    expect(targetYear(2026, 8, new Date(2026, 2, 1))).toBe(2027);
  });
});

describe('page summary for Sibiu', () => {
  it('asks for a media before giving a verdict', () => {
    const scored = score(model, latest.rows, null, 0);
    const copy = verdictCopy(model, scored, null, false);
    expect(copy.verdict).toBe('Scrie media de admitere.');
    expect(copy.sub).toContain('61 de specializări în Sibiu');
    expect(copy.sub).toContain('pragul din 2026');
    const buckets = bucketScored(scored, null);
    expect(buckets.above).toHaveLength(61);
    expect(buckets.below).toHaveLength(0);
    expect(groupCopy(model, null).above.heading).toBe('Specializările din Sibiu');
  });

  it('counts cleared cutoffs and sets vacancies and aptitude courses aside', () => {
    const scored = score(model, latest.rows, 8.6, 0);
    const copy = verdictCopy(model, scored, 8.6, false);
    expect(copy.verdict).toBe('Cu 8.60, ești peste pragul estimat la 51 din 61 de specializări din Sibiu.');
    expect(copy.sub).toContain('56 specializări au avut locuri neocupate');
    expect(copy.sub).not.toContain('estimată din note');
    expect(verdictCopy(model, scored, 8.6, true).sub).toContain('estimată din note');

    const buckets = bucketScored(scored, 8.6);
    expect(buckets.above).toHaveLength(51);
    expect(buckets.below).toHaveLength(10);
    expect(buckets.open).toHaveLength(56);
    expect(buckets.above.length + buckets.below.length + buckets.open.length + buckets.aside.length)
      .toBe(latest.rows.length);
    expect(groupCopy(model, 8.6).above.heading).toBe('Aici ai șanse');
  });

  it('says so when no cutoff is cleared', () => {
    const copy = verdictCopy(model, score(model, latest.rows, 1, 0), 1, false);
    expect(copy.verdict).toBe('Cu 1.00, nu ești peste niciunul dintre pragurile estimate din Sibiu.');
  });

  it('orders the hardest cleared course first and the nearest miss first', () => {
    const cutoffs = (list: ReturnType<typeof score>): number[] =>
      list.map((s) => (s.prediction.kind === 'estimate' ? s.prediction.cutoff : NaN));
    const buckets = bucketScored(score(model, latest.rows, 8.6, 0), 8.6);
    const above = cutoffs(buckets.above);
    const below = cutoffs(buckets.below);
    expect(above).toEqual([...above].sort((a, b) => b - a));
    expect(below).toEqual([...below].sort((a, b) => a - b));
    expect(Math.max(...above)).toBeLessThanOrEqual(8.6);
    expect(Math.min(...below)).toBeGreaterThan(8.6);
  });

  it('filters by filiera and by a search without diacritics', () => {
    const scored = score(model, latest.rows, null, 0);
    const teoretica = filterScored(scored, 'teoretica', '');
    expect(teoretica.length).toBeGreaterThan(0);
    expect(teoretica.every((s) => s.row.filiera === 'teoretica')).toBe(true);
    const found = filterScored(scored, 'toate', '  stiinte ');
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((s) => fold(`${s.row.schoolName} ${s.row.specLabel} ${s.row.profile}`)
      .includes('stiinte'))).toBe(true);
    expect(filterScored(scored, 'toate', 'zzzz')).toHaveLength(0);
  });

  it('reports the range of band widths and the in-sample caveat', () => {
    const scored = score(model, latest.rows, null, 0);
    expect(epochCopy(model, scored)).toBe(
      'fiecare liniuță = un prag · praguri 2026 → estimare 2027 · bandă orientativă ±0.53–1.35',
    );
    // With no competitive course the county-wide width stands in.
    expect(epochCopy(model, [])).toContain(`±${(model.sd * 1.2815515655446004).toFixed(2)}`);
    const note = modelNoteCopy(model);
    expect(note).toContain('81,72%');
    expect(note).toContain('nu este o validare independentă');
    expect(note).toContain('nu garanții de admitere');
  });
});

describe('opening county and school names', () => {
  it('opens on the remembered county, else Sibiu, else the first published', () => {
    expect(initialCounty(['AB', 'CJ', 'SB'], null)).toBe('SB');
    expect(initialCounty(['AB', 'CJ', 'SB'], 'CJ')).toBe('CJ');
    expect(initialCounty(['AB', 'CJ', 'SB'], 'ZZ')).toBe('SB');
    expect(initialCounty(['AB', 'CJ'], null)).toBe('AB');
    expect(initialCounty([], 'SB')).toBeUndefined();
  });

  it('lowers connecting words in mixed-case school names for display', () => {
    expect(schoolDisplayName('Colegiul Național "Samuel Von Brukenthal" Sibiu'))
      .toBe('Colegiul Național "Samuel von Brukenthal" Sibiu');
    expect(schoolDisplayName('Colegiul "Școala Națională De Gaz" Mediaș'))
      .toBe('Colegiul "Școala Națională de Gaz" Mediaș');
    expect(schoolDisplayName('Liceul Tehnologic Construcții Și Arhitectură "Carol I" Sibiu'))
      .toBe('Liceul Tehnologic Construcții și Arhitectură "Carol I" Sibiu');
    expect(schoolDisplayName('COLEGIUL "ȘCOALA NAȚIONALĂ DE GAZ" MEDIAȘ'))
      .toBe('COLEGIUL "ȘCOALA NAȚIONALĂ DE GAZ" MEDIAȘ');
    expect(schoolDisplayName('Liceul Teoretic "Onisifor Ghibu" Sibiu'))
      .toBe('Liceul Teoretic "Onisifor Ghibu" Sibiu');
  });
});
