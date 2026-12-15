/** Official static archive JSON, as labelled by the adjacent specialization table. */
import type { AdmissionRow } from '../schema.js';
import { normalizeText } from '../util/diacritics.js';
import { parseMediaCell } from '../util/media.js';
import { PageStructureError, toFiliera, type ParseContext } from './repartizare.js';

export function parseSpecializations(json: string, ctx: ParseContext): AdmissionRow[] {
  const fail = (detail: string): never => { throw new PageStructureError(ctx.sourceUrl, detail); };
  const url = new URL(ctx.sourceUrl);
  if (url.hostname !== 'static.admitere.edu.ro' ||
      url.pathname !== `/${ctx.year}/repartizare/${ctx.county}/data/specialization.json`) {
    fail('source URL does not identify the requested county/year repartizare data');
  }
  let data: unknown;
  try { data = JSON.parse(json); } catch { return fail('invalid JSON'); }
  if (!Array.isArray(data) || data.length === 0) return fail('expected nonempty specialization array');
  const seen = new Set<string>();
  return data.map((value: unknown, index): AdmissionRow => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(`row ${index}: expected object`);
    const record = value as Record<string, unknown>;
    const text = (key: string): string => {
      const field = record[key];
      if (typeof field !== 'string' || field.trim() === '') return fail(`row ${index}: missing ${key}`);
      return normalizeText(field);
    };
    const integer = (key: string): number => {
      const field = text(key);
      if (!/^\d+$/.test(field) || !Number.isSafeInteger(Number(field))) return fail(`row ${index}: invalid ${key}`);
      return Number(field);
    };
    if (text('j') !== ctx.county) return fail(`row ${index}: wrong county`);
    if (text('fi') !== 'Zi') return fail(`row ${index}: unsupported attendance form`);
    if (record['n'] !== undefined && text('n') !== 'Liceal') return fail(`row ${index}: unsupported level`);
    const dual = record['d'] === undefined ? 'NU' : text('d');
    if (dual !== 'DA' && dual !== 'NU') return fail(`row ${index}: invalid dual flag`);
    const schoolCode = text('lc');
    const specId = text('c');
    const key = `${schoolCode}/${specId}`;
    if (seen.has(key)) return fail(`row ${index}: duplicate specialization ${key}`);
    seen.add(key);
    const filiera = toFiliera(text('f'), ctx);
    const seats = integer('nlt');
    const occupiedSeats = integer('nlo');
    const bilingual = text('lb');
    const specLabel = text('sp') + (bilingual === '-' ? '' : ` (bilingv: ${bilingual})`) +
      (dual === 'DA' ? ' (dual)' : '');
    let lastMedia: number | null;
    try { lastMedia = parseMediaCell(record['um'] === null ? '-' : text('um')); }
    catch { return fail(`row ${index}: invalid current cutoff`); }
    return { year: ctx.year, county: ctx.county, schoolCode, schoolName: text('l'),
      specId, specLabel, profile: text('p'), filiera, limba: text('lp'), seats, occupiedSeats,
      lastMedia, vocational: filiera === 'vocationala' };
  });
}

/**
 * The previous year's cutoffs, as carried in a table's `uma` column.
 *
 * These are published by the ministry but belong to another year's allocation,
 * which nothing here has seen. The column is not reliable in general: the 2026
 * tables' `uma` matches the real 2025 cutoff for 4 of 1,476 matched courses.
 * Callers therefore name each table they trust, publish the result as
 * `derived`, and keep it out of the model.
 *
 * Each row keeps its course identity from the table it came from, including
 * that table's option code as a key (the previous year's code is unknown).
 * Seats and occupancy are not carried: the column has none. Rows without a
 * previous-year value are omitted.
 */
export function parsePreviousYearCutoffs(json: string, ctx: ParseContext): AdmissionRow[] {
  const rows = parseSpecializations(json, ctx);
  const data = JSON.parse(json) as Record<string, unknown>[];
  return rows.flatMap((row, index): AdmissionRow[] => {
    const cell = data[index]?.['uma'];
    if (typeof cell !== 'string') return [];
    let lastMedia: number | null;
    try { lastMedia = parseMediaCell(normalizeText(cell)); }
    catch { throw new PageStructureError(ctx.sourceUrl, `row ${index}: invalid previous-year cutoff`); }
    if (lastMedia === null) return [];
    // The previous year's seats and occupancy are not in this table.
    return [{ year: ctx.year - 1, county: row.county, schoolCode: row.schoolCode, schoolName: row.schoolName,
      specId: row.specId, specLabel: row.specLabel, profile: row.profile, filiera: row.filiera,
      limba: row.limba, seats: null, lastMedia, vocational: row.vocational }];
  });
}
