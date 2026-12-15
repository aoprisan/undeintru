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
