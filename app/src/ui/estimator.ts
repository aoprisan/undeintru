/** The school-record estimator panel. */

import {
  MarksError,
  predictMarks,
  type SchoolGrade,
  type StudentRecord,
  type YearlyMedia,
} from '../model/marks.js';
import { SIBIU_SCHOOLS } from '../model/sibiu-schools.js';
import { el } from './dom.js';
import { fmt } from './text.js';

const GRADE_LABELS: Readonly<Record<SchoolGrade, string>> = {
  5: 'a V-a',
  6: 'a VI-a',
  7: 'a VII-a',
  8: 'a VIII-a',
};

const SCHOOL_GRADES = [5, 6, 7, 8] as const;

/**
 * For a child who has not sat the exam yet: estimate a media from the school
 * record. See `model/marks.ts` for what the estimate rests on — the short
 * version is that school marks run higher than exam marks, and by how much is
 * measured from the published 2025 national results rather than assumed.
 *
 * This is the one number on the page that does not come from the dataset the
 * app loaded, so it says where it comes from. The cutoffs it is compared
 * against are a separate matter, and while they are synthetic the banner at
 * the top of the page says so.
 */
export function buildEstimator(
  onUse: (mean: number, sd: number, grade: SchoolGrade) => void,
  onClear: () => void,
): HTMLElement {
  const gradeSelect = el(
    'select',
    { id: 'est-grade' },
    ...SCHOOL_GRADES.map((g) => el('option', { value: String(g) }, `clasa ${GRADE_LABELS[g]}`)),
  );
  gradeSelect.value = '8';
  const schoolSelect = el('select', { id: 'est-school' },
    el('option', { value: '' }, 'Altă școală / nu știu — estimare națională'),
    ...[...SIBIU_SCHOOLS].sort((a, b) => a.name.localeCompare(b.name, 'ro')).map(school =>
      el('option', { value: school.code }, school.name + (school.n < 20 ? ' — date insuficiente' : ''))));
  const motherTongue = el('select', { id: 'est-mother-tongue' },
    el('option', { value: '' }, 'Alege'),
    el('option', { value: 'no' }, 'Nu'),
    el('option', { value: 'yes' }, 'Da'));

  const sheet = el('div', { class: 'est-subjects' });
  const result = el(
    'p',
    { class: 'est-result', 'data-state': 'empty' },
    'Completează cel puțin o medie generală anuală.',
  );
  const useButton = el('button', { type: 'button', class: 'est-use', disabled: '' });
  useButton.textContent = 'Folosește media estimată';

  let estimate: { mean: number; sd: number } | null = null;

  const markInput = (attrs: Record<string, string>): HTMLInputElement =>
    el('input', {
      type: 'number',
      min: '1',
      max: '10',
      step: '0.01',
      inputmode: 'decimal',
      placeholder: '–',
      ...attrs,
    });

  function subjectBlock(
    subject: 'school',
    label: string,
    upTo: SchoolGrade,
  ): HTMLElement {
    return el(
      'div',
      { class: 'est-subject' },
      el('h3', {}, label),
      el(
        'div',
        { class: 'est-cells' },
        ...SCHOOL_GRADES.filter((g) => g <= upTo).map((g) =>
          el(
            'label',
            { class: 'est-cell' },
            el('span', {}, `cls. ${GRADE_LABELS[g].replace('a ', '').replace('-a', '')}`),
            markInput({ 'data-subject': subject, 'data-grade': String(g) }),
          ),
        ),
      ),
    );
  }

  function rebuild(): void {
    const upTo = Number(gradeSelect.value) as SchoolGrade;
    const blocks = [
      subjectBlock('school', 'Medii generale anuale — toate materiile', upTo),
    ];
    if (upTo === 8) {
      blocks.push(
        el(
          'div',
          { class: 'est-subject' },
          el('h3', {}, 'Simulare, dacă a dat-o'),
          el(
            'div',
            { class: 'est-cells' },
            el(
              'label',
              { class: 'est-cell' },
              el('span', {}, 'română'),
              markInput({ 'data-sim': 'romana' }),
            ),
            el(
              'label',
              { class: 'est-cell' },
              el('span', {}, 'matematică'),
              markInput({ 'data-sim': 'matematica' }),
            ),
          ),
        ),
      );
    }
    sheet.replaceChildren(...blocks);
    recompute();
  }

  function recompute(): void {
    const currentGrade = Number(gradeSelect.value) as SchoolGrade;
    const school: YearlyMedia[] = [];
    const simulare: { romana?: number; matematica?: number } = {};

    for (const input of sheet.querySelectorAll('input')) {
      const raw = input.value.trim();
      if (raw === '') continue;
      const value = Number(raw);
      const subject = input.dataset['subject'];
      const grade = Number(input.dataset['grade']) as SchoolGrade;
      if (subject === 'school') school.push({ grade, media: value });
      else if (input.dataset['sim'] === 'romana') simulare.romana = value;
      else if (input.dataset['sim'] === 'matematica') simulare.matematica = value;
    }

    estimate = null;
    useButton.setAttribute('disabled', '');

    if (motherTongue.value !== 'no') {
      result.dataset['state'] = 'empty';
      result.textContent = motherTongue.value === 'yes'
        ? 'Estimarea nu acoperă candidații care susțin proba de limbă maternă. Introdu media oficială de admitere după examen.'
        : 'Alege dacă elevul susține proba de limbă maternă.';
      return;
    }
    if (school.length === 0) {
      result.dataset['state'] = 'empty';
      result.textContent = 'Completează cel puțin o medie generală anuală.';
      return;
    }

    const record: StudentRecord = {
      schoolCode: schoolSelect.value,
      currentGrade,
      school,
      takesMotherTongue: false,
      ...(simulare.romana !== undefined || simulare.matematica !== undefined ? { simulare } : {}),
    };

    try {
      const p = predictMarks(record);
      estimate = { mean: p.media.mean, sd: p.media.sd };
      result.dataset['state'] = 'ready';
      result.replaceChildren(
        'Media estimată la evaluare: ',
        el('b', {}, fmt(p.media.mean)),
        `. Interval orientativ de 80%: între ${fmt(p.media.interval[0])} și ${fmt(p.media.interval[1])} `,
        `— română ~${fmt(p.romana.mean)}, matematică ~${fmt(p.matematica.mean)}. `,
        'Notele din școală sunt de obicei mai mari decât cele de la evaluare. ' +
          'Relația cu media generală este calibrată pe 143.183 de candidați din 2025. ' +
          'Pentru anii rămași și simulare, incertitudinea include ipoteze nevalidate pe date reale.',
      );
      const local = SIBIU_SCHOOLS.find(school => school.code === schoolSelect.value);
      result.append(local && local.n >= 20
        ? ` Pilot Sibiu: ajustare pentru ${local.name}, pe baza a ${local.n} candidați din 2025 cu medii școlare comparabile. Intervalele rămân orientative, nu sunt validate separat pentru fiecare școală.`
        : ' Se folosește estimarea națională; nu există o ajustare locală suficient susținută pentru școala aleasă.');
      useButton.removeAttribute('disabled');
    } catch (err) {
      result.dataset['state'] = 'error';
      result.textContent =
        err instanceof MarksError
          ? 'Verifică notele: fiecare trebuie să fie între 1 și 10, câte una pe clasă.'
          : 'Estimarea nu a putut fi calculată.';
    }
  }

  gradeSelect.addEventListener('change', () => { onClear(); rebuild(); });
  sheet.addEventListener('input', () => { onClear(); recompute(); });
  motherTongue.addEventListener('change', () => { onClear(); recompute(); });
  schoolSelect.addEventListener('change', () => { onClear(); recompute(); });
  useButton.addEventListener('click', () => {
    if (estimate) onUse(estimate.mean, estimate.sd, Number(gradeSelect.value) as SchoolGrade);
  });
  rebuild();

  return el(
    'details',
    { class: 'estimator' },
    el('summary', {}, 'Copilul nu a dat încă evaluarea? Estimează media din notele din școală'),
    el(
      'div',
      { class: 'estimator-body' },
      el(
        'p',
        { class: 'est-lede' },
        'Scrie mediile generale anuale, calculate peste toate materiile, nu mediile pe discipline. Cu cât mai sunt ani ' +
          'până la examen, cu atât estimarea e mai vagă — și o arată ca atare, în loc să ' +
          'pretindă o precizie pe care nu o are.',
      ),
      el(
        'div',
        { class: 'est-grade' },
        el('label', { for: 'est-grade' }, 'În ce clasă e copilul?'),
        gradeSelect,
      ),
      el('label', { for: 'est-mother-tongue' }, 'Susține proba de limbă maternă?'),
      motherTongue,
      el('label', { for: 'est-school' }, 'Școala actuală a copilului — pilot municipiul Sibiu'),
      schoolSelect,
      el('p', { class: 'est-lede' }, 'Alege școala unde învață acum, nu liceul dorit. Ajustarea folosește diferența observată la examen pentru aceeași medie școlară, nu un clasament. Dacă elevul a schimbat școala, estimarea națională poate fi mai potrivită. Pilotul nu acoperă proba de limbă maternă.'),
      sheet,
      result,
      useButton,
    ),
  );
}
