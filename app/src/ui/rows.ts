/** One row of the list, and the groups rows are sorted into. */

import type { AdmissionRow } from '../data/schema.js';
import { chanceBand } from '../model/predict.js';
import { el, pos } from './dom.js';
import type { Scored } from './summary.js';
import { CHANCE_LABEL, fmt, schoolDisplayName } from './text.js';

/**
 * A row is a small multiple of the ruler at the top: the same 1–10 scale, the
 * predicted cutoff's 80% interval drawn on it, and the family's media as a
 * rule through every row at the same x — so the whole list reads as one chart.
 */
export interface RowView {
  readonly li: HTMLLIElement;
  readonly plot: HTMLElement;
  readonly meta: HTMLElement;
}

export function buildRow(row: AdmissionRow, index: number): RowView {
  const li = el('li', { class: 'row' });
  li.style.setProperty('--i', String(index));

  const details = [row.specLabel, row.profile, row.seats === null ? '' : `${row.seats} locuri în ${row.year}`].filter(
    (part) => part !== '',
  );
  if (row.limba !== 'Româna' && row.limba !== '') details.splice(2, 0, `predare în ${row.limba}`);

  const plot = el('div', { class: 'plot', 'aria-hidden': 'true' });
  const meta = el('div', { class: 'row-meta' });

  li.append(
    el('div', { class: 'row-id' }, el('h3', {}, schoolDisplayName(row.schoolName)), el('p', {}, details.join(' · '))),
    meta,
    plot,
  );

  return { li, plot, meta };
}

/** Redraw one row's chart and its right-hand figures for the current media. */
export function paintRow(view: RowView, scored: Scored, media: number | null): void {
  const { prediction, row } = scored;
  const line = el('span', { class: 'plot-line' });

  if (prediction.kind === 'estimate') {
    const [lo, hi] = prediction.interval;
    const fill =
      media === null ? 0 : Math.min(100, Math.max(0, ((media - lo) / (hi - lo)) * 100));

    const band = el('span', { class: 'band' }, el('i'));
    band.style.setProperty('--lo', String(pos(lo)));
    band.style.setProperty('--hi', String(pos(hi)));
    band.style.setProperty('--f', String(fill));

    const point = el('span', { class: 'point' });
    point.style.setProperty('--x', String(pos(prediction.cutoff)));

    view.plot.replaceChildren(el('span', { class: 'plot-base' }), band, point, line);

    const chance = chanceBand(prediction.probability);
    view.meta.replaceChildren(
      media === null
        ? el('span', { class: 'chance chance-num' }, fmt(prediction.cutoff))
        : el('span', { class: 'chance', 'data-band': chance }, CHANCE_LABEL[chance]),
      el('span', { class: 'figures' }, media === null ? 'prag' : `prag ~${fmt(prediction.cutoff)}`),
      el('span', { class: 'figures' }, `${fmt(lo)}–${fmt(hi)}`),
    );
  } else {
    const note =
      prediction.kind === 'open'
        ? 'nu s-a umplut'
        : prediction.reason === 'vocational'
          ? 'decide proba'
          : prediction.reason === 'no-cutoff' ? 'fără prag publicat' : 'fără istoric';

    view.plot.replaceChildren(
      el('span', { class: 'plot-flat' }),
      el('span', { class: 'plot-note' }, note),
      line,
    );

    const label =
      prediction.kind === 'open'
        ? 'a rămas loc'
        : prediction.reason === 'vocational'
          ? 'probă de aptitudini'
          : prediction.reason === 'no-cutoff' ? 'fără prag publicat' : 'fără istoric';
    const figures =
      prediction.kind === 'open'
        ? `${(row.seats ?? 0) - (row.occupiedSeats ?? row.seats ?? 0)} locuri neocupate în ${row.year}`
        : prediction.reason === 'vocational'
          ? 'media nu decide'
          : prediction.reason === 'no-cutoff' ? 'date insuficiente' : 'nou anul acesta';

    view.meta.replaceChildren(
      el(
        'span',
        { class: 'chance', 'data-band': 'none' },
        label,
      ),
      el('span', { class: 'figures' }, figures),
    );
  }

  if (media === null) {
    line.setAttribute('hidden', 'hidden');
  } else {
    line.style.setProperty('--x', String(pos(media)));
  }
}

export interface Group {
  readonly section: HTMLElement;
  readonly heading: HTMLElement;
  readonly count: HTMLElement;
  readonly note: HTMLElement;
  readonly list: HTMLElement;
}

export function buildGroup(): Group {
  const heading = el('span', {});
  const count = el('b', {});
  const note = el('p', { class: 'group-note' });
  const list = el('ol', { class: 'rows' });
  const section = el(
    'section',
    { class: 'group', hidden: 'hidden' },
    el('h2', { class: 'group-head' }, heading, count),
    note,
    list,
  );
  return { section, heading, count, note, list };
}
