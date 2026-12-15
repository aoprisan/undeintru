import './style.css';
import { buildShortlist, historicalFacts } from './shortlist.js';
import { courseSnapshots } from './data/shortlist.js';
import {
  assertIndexedDataset,
  assertDatasetIndex,
  MEDIA_FORMULA_EPOCH_YEAR,
  type AdmissionRow,
  type CountyDataset,
  type DatasetIndex,
  type DatasetIndexEntry,
  type Filiera,
} from './data/schema.js';
import { parseMediaInput } from './data/media-input.js';
import { latestLoad } from './data/latest-load.js';
import { countyName } from './data/counties.js';
import { reloadOnNewServiceWorker } from './sw-update.js';
import { fitCutoffModel, hasVacancies, specKey, Z_80, type FittedModel } from './model/predict.js';
import { empiricalSpread } from './model/calibration.js';
import type { SchoolGrade } from './model/marks.js';
import { el, mustFind, pos, SCALE_MAX, SCALE_MIN } from './ui/dom.js';
import { buildEstimator } from './ui/estimator.js';
import { buildGroup, buildRow, paintRow, type RowView } from './ui/rows.js';
import {
  bucketScored,
  epochCopy,
  filterScored,
  GROUP_KEYS,
  groupCopy,
  modelNoteCopy,
  score,
  targetYear,
  verdictCopy,
} from './ui/summary.js';
import { COUNTY_STORAGE_KEY, FILIERA_LABEL, fmt, initialCounty, nSpec } from './ui/text.js';

const DATA_ROOT = new URL('data/v1/', document.baseURI);

async function loadJson(path: string): Promise<unknown> {
  const url = new URL(path, DATA_ROOT);
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`GET ${url.pathname} -> ${res.status}`);
  return (await res.json()) as unknown;
}

// --- the page ---------------------------------------------------------------

/** Group index entries by county, newest year first. */
function byCounty(index: DatasetIndex): Map<string, DatasetIndexEntry[]> {
  const map = new Map<string, DatasetIndexEntry[]>();
  for (const entry of index.datasets) {
    const list = map.get(entry.county) ?? [];
    list.push(entry);
    map.set(entry.county, list);
  }
  for (const list of map.values()) list.sort((a, b) => b.year - a.year);
  return map;
}

const root = mustFind('#app');

function buildUi(index: DatasetIndex): void {
  const shortlist = buildShortlist();
  const counties = byCounty(index);
  const countyCodes = [...counties.keys()].sort();
  let savedCounty: string | null = null;
  try { savedCounty = localStorage.getItem(COUNTY_STORAGE_KEY); } catch { /* storage unavailable: use the default */ }
  const firstCounty = initialCounty(countyCodes, savedCounty);

  if (firstCounty === undefined) {
    root.replaceChildren(
      el('header', { class: 'masthead' }, el('h1', { class: 'wordmark' }, 'unde intru')),
      el(
        'div',
        { class: 'empty' },
        'Nu există încă date publicate. Vino înapoi după ce apar rezultatele repartizării.',
      ),
    );
    return;
  }

  // --- the console
  const countySelect = el(
    'select',
    { id: 'county' },
    ...countyCodes.map((c) => el('option', { value: c }, countyName(c))),
  );
  const mediaInput = el('input', {
    id: 'media',
    class: 'media-input',
    type: 'number',
    min: '1',
    max: '10',
    step: '0.01',
    inputmode: 'decimal',
    placeholder: '9.85',
    'aria-describedby': 'verdict',
  });
  const estimateMark = el('span', { class: 'estimate-mark', hidden: 'hidden' });

  const ruler = el('div', { class: 'ruler', 'aria-hidden': 'true' });
  const youLine = el('div', { class: 'you', hidden: 'hidden' }, el('b'));
  const verdict = el('p', { class: 'verdict', id: 'verdict' });
  const verdictSub = el('p', { class: 'verdict-sub' });
  const epoch = el('p', { class: 'epoch' });
  const banner = el('div', { class: 'banner', hidden: 'hidden' });
  const retry = el('button', { type: 'button', class: 'chip', hidden: 'hidden' }, 'Încearcă din nou');

  const estimator = buildEstimator((mean, sd, grade) => {
    estimatedGrade = grade;
    refit();
    mediaInput.value = fmt(mean);
    estimatedMediaSd = sd;
    estimateMark.hidden = false;
    estimateMark.textContent = `estimare ±${(sd * Z_80).toFixed(2)}`;
    refresh();
  }, () => {
    if (estimatedMediaSd === 0) return;
    mediaInput.value = '';
    estimatedMediaSd = 0;
    estimatedGrade = 8;
    estimateMark.hidden = true;
    refit();
    refresh();
  });

  // --- the list
  const search = el('input', {
    id: 'search',
    class: 'text-input',
    type: 'search',
    placeholder: 'liceu sau specializare',
    autocomplete: 'off',
  });
  const filieraButtons = (['toate', ...(['teoretica', 'tehnologica', 'vocationala'] as const)] as const).map(
    (value) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          'data-filiera': value,
          'aria-pressed': value === 'toate' ? 'true' : 'false',
        },
        value === 'toate' ? 'Toate' : FILIERA_LABEL[value],
      ),
  );
  const filterNote = el('p', { class: 'filter-note' });

  const groups = {
    above: buildGroup(),
    open: buildGroup(),
    below: buildGroup(),
    aside: buildGroup(),
  };
  const chart = el(
    'div',
    { class: 'chart' },
    groups.above.section,
    groups.open.section,
    groups.below.section,
    groups.aside.section,
  );
  const emptyState = el('p', { class: 'empty', hidden: 'hidden' });

  const modelNote = el('p', {});
  const dataNote = el('p', {});

  root.replaceChildren(
    el(
      'header',
      { class: 'masthead' },
      el('h1', { class: 'wordmark' }, el('em', {}, 'unde '), 'intru'),
      el('p', {}, 'Pragurile de admitere la liceu, cu tot cu cât se pot muta.'),
    ),
    el(
      'main',
      {},
      el(
        'section',
        { class: 'console' },
        el(
          'div',
          { class: 'console-top' },
          el(
            'div',
            { class: 'media-field' },
            el('label', { for: 'media' }, 'Media de admitere'),
            mediaInput,
            estimateMark,
          ),
          el(
            'div',
            { class: 'county-field' },
            el('label', { for: 'county' }, 'Județul'),
            countySelect,
          ),
        ),
        ruler,
        el('div', { 'aria-live': 'polite' }, verdict, verdictSub),
        retry,
        epoch,
      ),
      banner,
      estimator,
      shortlist.section,
      el(
        'div',
        { class: 'list-controls', id: 'lista' },
        el(
          'div',
          { class: 'search-field' },
          el('label', { for: 'search' }, 'Caută'),
          search,
        ),
        el('div', { class: 'chips' }, ...filieraButtons),
      ),
      filterNote,
      chart,
      emptyState,
      el(
        'div',
        { class: 'notes' },
        el(
          'section',
          {},
          el('h2', {}, 'Cum se citește'),
          el(
            'p',
            {},
            'Bara arată intervalul în care poate cădea pragul anul viitor. Partea plină e ' +
              'cât din interval ai depășit; linia verticală e media copilului tău.',
          ),
        ),
        el('section', {}, el('h2', {}, 'Cât de sigur e'), modelNote),
        el(
          'section',
          {},
          el('h2', {}, 'Media de admitere'),
          el(
            'p',
            {},
            `Din ${MEDIA_FORMULA_EPOCH_YEAR}: (nota la română + nota la matematică) / 2, ` +
              'trunchiată la două zecimale — 9.855 rămâne 9.85. Mediile de dinainte se ' +
              'calculau altfel și nu se compară cu acestea.',
          ),
        ),
        el('section', {}, el('h2', {}, 'De unde vin datele'), dataNote),
      ),
    ),
  );

  // --- state
  let model: FittedModel | null = null;
  let latest: CountyDataset | null = null;
  let views = new Map<string, RowView>();
  let estimatedMediaSd = 0;
  let estimatedGrade: SchoolGrade = 8;
  let history: CountyDataset[] = [];

  function refit(): void {
    if (!latest) return;
    const target = targetYear(latest.year, estimatedGrade, new Date());
    model = fitCutoffModel(history, target, { spreadFloor: empiricalSpread });
  }
  let filiera: Filiera | 'toate' = 'toate';

  function currentMedia(): number | null {
    const media = parseMediaInput(mediaInput.value);
    mediaInput.setAttribute('aria-invalid', String(mediaInput.value !== '' && media === null));
    return media;
  }

  function drawRuler(rows: readonly AdmissionRow[]): void {
    const ticks = rows
      .filter((row) => row.lastMedia !== null && !row.vocational)
      .map((row) => {
        const tick = el('span', { class: 'ruler-tick' });
        tick.style.setProperty('--x', String(pos(row.lastMedia ?? SCALE_MIN)));
        return tick;
      });

    const grades: HTMLElement[] = [];
    for (let m = SCALE_MIN; m <= SCALE_MAX; m += 1) {
      const grade = el('span', { class: 'ruler-grade' }, el('span', {}, String(m)));
      grade.style.setProperty('--x', String(pos(m)));
      grades.push(grade);
    }

    ruler.replaceChildren(el('span', { class: 'ruler-base' }), ...ticks, ...grades, youLine);
  }

  function refresh(): void {
    if (!model || !latest) return;
    const media = currentMedia();
    const scored = score(model, latest.rows, media, estimatedMediaSd);

    // the family's own line, on the ruler and through every row
    if (media === null) {
      youLine.hidden = true;
    } else {
      youLine.hidden = false;
      youLine.style.setProperty('--x', String(pos(media)));
      const flag = youLine.firstElementChild;
      if (flag) flag.textContent = fmt(media);
    }

    const copy = verdictCopy(model, scored, media, estimatedMediaSd > 0);
    verdict.textContent = copy.verdict;
    verdictSub.textContent = copy.sub;
    epoch.textContent = epochCopy(model, scored);
    modelNote.textContent = modelNoteCopy(model);

    // the list
    const visible = filterScored(scored, filiera, search.value);
    filterNote.textContent =
      visible.length === scored.length
        ? ''
        : `Filtrul arată ${visible.length} din ${nSpec(scored.length)}.`;

    const buckets = bucketScored(visible, media);
    const headings = groupCopy(model, media);
    for (const key of GROUP_KEYS) {
      const bucket = buckets[key];
      const group = groups[key];
      group.heading.textContent = headings[key].heading;
      group.note.textContent = headings[key].note;
      group.section.hidden = bucket.length === 0;
      group.count.textContent = String(bucket.length);
      group.list.replaceChildren(
        ...bucket.map((s) => {
          const view = views.get(specKey(s.row));
          if (!view) throw new Error(`no row for ${specKey(s.row)}`);
          paintRow(view, s, media);
          return view.li;
        }),
      );
    }

    emptyState.hidden = visible.length > 0;
    if (visible.length === 0) {
      emptyState.textContent = 'Nicio specializare nu se potrivește filtrului. Șterge căutarea sau alege altă filieră.';
    }
  }

  const loadCounty = latestLoad(async (code: string) => {
    const entries = counties.get(code) ?? [];
    const datasets = await Promise.all(entries.map(async (entry) =>
      assertIndexedDataset(await loadJson(entry.path), entry)));
    datasets.sort((a, b) => a.year - b.year);
    if (datasets.length === 0) throw new Error(`no datasets for ${code}`);
    return datasets;
  });
  let countyRequest = 0;

  async function selectCounty(code: string): Promise<void> {
    const request = ++countyRequest;
    model = null;
    latest = null;
    history = [];
    chart.hidden = true;
    ruler.hidden = true;
    emptyState.hidden = true;
    banner.hidden = true;
    retry.hidden = true;
    epoch.textContent = '';
    modelNote.textContent = '';
    dataNote.textContent = '';
    filterNote.textContent = '';
    verdict.textContent = `Se încarcă datele pentru ${countyName(code)}…`;
    verdictSub.textContent = '';
    try {
      const result = await loadCounty(code);
      if (result.kind === 'stale') return;
      if (result.kind === 'error') throw new Error('county load failed');
      const datasets = result.value;

      const newest = datasets[datasets.length - 1];
      if (!newest) throw new Error(`no datasets for ${code}`);

      latest = newest;
      history = datasets;
      refit();

      // Rows are built once per county and then only repainted, so the entry
      // animation runs on arrival and never again on a keystroke.
      views = new Map(
        [...newest.rows]
          .sort((a, b) => (b.lastMedia ?? -1) - (a.lastMedia ?? -1))
          .map((row, i) => {
            const view = buildRow(row, i);
            const facts = el('details', { class: 'course-history' },
              el('summary', {}, 'Istoric și surse'), historicalFacts(courseSnapshots(row, datasets)));
            const actions = el('div', { class: 'course-actions' }, shortlist.button(row, datasets), facts);
            view.li.append(actions);
            return [specKey(row), view] as const;
          }),
      );

      drawRuler(newest.rows.filter((row) => !hasVacancies(row) && !row.vocational));

      const synthetic = datasets.some((d) => d.provenance === 'synthetic');
      banner.hidden = !synthetic;
      if (synthetic) {
        banner.replaceChildren(
          el('strong', {}, 'Date simulate.'),
          'Pragurile de mai jos sunt generate ca să testeze aplicația și modelul. Nu sunt ' +
            'cifre reale și nicio decizie nu ar trebui luată după ele.',
        );
      }
      dataNote.textContent = synthetic
        ? 'Deocamdată sunt date simulate, generate în acest proiect. Cifrele reale vin din ' +
          'listele publicate pe admitere.edu.ro, descărcate și verificate înainte de publicare.'
        : `Praguri publicate pe admitere.edu.ro pentru ${countyName(code)}, ${newest.year}. Locurile și codurile sunt istorice, nu oferta confirmată pentru anul estimat.` +
          datasets.filter((d) => d.provenance === 'derived').map((d) =>
            ` Pragurile din ${d.year} sunt preluate din coloana „anul anterior” a tabelului ${d.year + 1}, ` +
            'nu sunt verificate și nu intră în estimare; le găsești la „Istoric și surse”.').join('');

      chart.hidden = false;
      ruler.hidden = false;
      chart.classList.add('entering');
      refresh();
      window.setTimeout(() => {
        if (request === countyRequest) chart.classList.remove('entering');
      }, 1200);
    } catch {
      if (request !== countyRequest) return;
      model = null;
      latest = null;
      chart.hidden = true;
      ruler.hidden = true;
      verdict.textContent = `Datele pentru ${countyName(code)} nu s-au încărcat.`;
      verdictSub.textContent = 'Verifică legătura la internet, încearcă din nou sau alege alt județ.';
      retry.hidden = false;
    }
  }

  retry.addEventListener('click', () => void selectCounty(countySelect.value));
  countySelect.addEventListener('change', () => {
    try { localStorage.setItem(COUNTY_STORAGE_KEY, countySelect.value); } catch { /* the choice just is not remembered */ }
    void selectCounty(countySelect.value);
  });
  mediaInput.addEventListener('input', () => {
    // A typed media is an exam result: exact, and no longer the estimate.
    estimatedMediaSd = 0;
    estimatedGrade = 8;
    refit();
    estimateMark.hidden = true;
    refresh();
  });
  search.addEventListener('input', refresh);
  for (const button of filieraButtons) {
    button.addEventListener('click', () => {
      const value = button.dataset['filiera'];
      if (value === undefined) return;
      filiera = value as Filiera | 'toate';
      for (const other of filieraButtons) {
        other.setAttribute('aria-pressed', other === button ? 'true' : 'false');
      }
      refresh();
    });
  }

  countySelect.value = firstCounty;
  void selectCounty(firstCounty);
}

async function main(): Promise<void> {
  try {
    buildUi(assertDatasetIndex(await loadJson('index.json'), 'index.json'));
  } catch (err) {
    root.replaceChildren(
      el('header', { class: 'masthead' }, el('h1', { class: 'wordmark' }, 'unde intru')),
      el(
        'div',
        { class: 'error' },
        el('h2', {}, 'Datele nu s-au încărcat'),
        el('p', {}, 'Verifică legătura la internet și reîncarcă pagina.'),
        el('code', {}, err instanceof Error ? err.message : String(err)),
      ),
    );
  }
}

reloadOnNewServiceWorker();
void main();
