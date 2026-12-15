/** Wording helpers with no DOM in them, so the test suite can run them. */

import type { Filiera } from '../data/schema.js';
import type { Chance } from '../model/predict.js';

export const fmt = (m: number): string => m.toFixed(2);

/**
 * Romanian counts the noun after twenty with "de": 19 specializări, but 20 de
 * specializări. The rule runs on the last two digits, so 101 drops it again.
 */
export function nSpec(n: number): string {
  if (n === 1) return '1 specializare';
  const tail = n % 100;
  const de = n >= 20 && !(tail >= 1 && tail <= 19);
  return de ? `${n} de specializări` : `${n} specializări`;
}

/** Fold diacritics so a search for "stiinte" finds "Științe". */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ș|ş/gi, 's')
    .replace(/ț|ţ/gi, 't')
    .toLowerCase();
}

const NAME_PARTICLES = new Set(['De', 'Și', 'Cel', 'Cu', 'Von', 'Lui', 'Din', 'Pentru']);

/**
 * The ministry's mixed-case school names capitalize every word: "Samuel Von
 * Brukenthal", "Școala Națională De Gaz". Lower the connecting words for
 * display only; the published data keeps the source spelling. Names published
 * entirely in capitals are left as they are.
 */
export function schoolDisplayName(name: string): string {
  if (name === name.toLocaleUpperCase('ro')) return name;
  return name.replace(/(?<=\s)[\p{Lu}][\p{Ll}]+(?=\s)/gu, (word) =>
    NAME_PARTICLES.has(word) ? word.toLocaleLowerCase('ro') : word);
}

/** Where the last chosen county is remembered in this browser. */
export const COUNTY_STORAGE_KEY = 'undeintru.judet';

/**
 * The county to open on: the one chosen last time if it is still published,
 * otherwise Sibiu, where the school estimator's pilot runs, otherwise the first.
 */
export function initialCounty(codes: readonly string[], saved: string | null): string | undefined {
  if (saved !== null && codes.includes(saved)) return saved;
  return codes.includes('SB') ? 'SB' : codes[0];
}

export const CHANCE_LABEL: Readonly<Record<Chance, string>> = {
  sigur: 'favorabil în model',
  probabil: 'probabil',
  incert: 'incert',
  'putin probabil': 'puțin probabil',
  improbabil: 'improbabil',
};

export const FILIERA_LABEL: Readonly<Record<Filiera, string>> = {
  teoretica: 'Teoretică',
  tehnologica: 'Tehnologică',
  vocationala: 'Vocațională',
};
