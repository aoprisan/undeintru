# Status

## Official simulation data — populated 2026-09-16

The published app now uses **official computerized-allocation results for all 41 counties and București**:

| Year | Courses | Offered seats | Provenance |
| --- | ---: | ---: | --- |
| 2026 | 5,201 | 153,152 | official |
| 2025 | 3,581 | 118,801 | official |

The complete ministry JSON responses, their county HTML pages, the scripts
that show how the pages load the responses, and source URL sidecars live in
`pipeline/fixtures/admitere/`. The app receives only normalized static JSON;
it makes no third-party runtime requests.

`pipeline/src/parse/specialization.ts` validates the county/year source URL,
required fields, nonnegative seat counts, duplicate codes, track, attendance form, dual status,
and cutoff values. Text passes through Romanian diacritic normalization and
cutoffs through the existing truncating media parser. Bilingual and dual
courses remain distinguishable. Published occupied counts above the offered
capacity are preserved (for example, 79 allocations for 78 places at București
Gheorghe Lazăr in 2025). Published null cutoffs remain null; a
published cutoff is retained even when some seats were unfilled.

The 2026 option codes were reassigned. Historical model matching now uses
school code and course details instead of assuming the same option code means
the same course each year. Ambiguous course identities are omitted. For Sibiu there are
27 unambiguous matching courses with binding cutoffs in both years. The source's
`uma` previous-year column contains inconsistencies and is not used by the model;
official cutoffs come from each year's own `um` field. The one exception, shown
as unverified history only, is described under “Unverified 2024 Sibiu cutoffs”.

Reproduce offline:

```
node --import tsx pipeline/src/cli.ts archive
node --import tsx pipeline/src/cli.ts emit
```

`just archive` and `just emit` are the corresponding recipes. Run `just check`
and `just build` before submitting changes. Where `just` is unavailable, run
its npm typecheck, ESLint, test, and build commands directly.

## Coverage limits

- All 42 county codes are covered in both 2025 and 2026.
- Two real allocation years. The earlier synthetic datasets were removed from
  publication so generated history cannot influence real-school predictions.
- The 2023–2024 landing pages remain reachable, but their news pages no longer
  link to allocation tables. A search-indexed 2024 allocation page returned
  HTTP 404. No earlier seat counts or course lists have been reconstructed from
  a later year's previous-cutoff column.
- These are computerized allocation tables. Aptitude-gated programs and later
  admission rounds are not included by the source snapshots.
- A 2025-only forecast has now been scored against 1,504 matched 2026 cutoffs:
  46.68% coverage of nominal 80% intervals before the spread floor described
  under “Empirical spread floor” below. Two real seasons cannot independently
  validate a spread learned from annual changes; see `docs/MODEL.md`.
- Short-history uncertainty retains prior floors and incorporates observed
  county shocks. Synthetic held-out tests improve under larger shared shocks;
  real calibration of the revised 2027 forecasts remains unverified.
- The old HTML-table parser remains an explicit stub. The current static portal
  has empty HTML table bodies populated from JSON, handled by the new importer.

## Existing application and exam-data pipeline

The static TypeScript PWA, shared schema, deterministic synthetic generators,
admission and marks models, offline cache, and emission validation are in place.
See [MODEL.md](MODEL.md), [MARKS.md](MARKS.md), and [UI.md](UI.md).

School-to-exam calibration uses 143,183 real EN 2025 records. The two- and
three-subject media formulas reproduce all 152,235 published 2025 averages.
The marks-model out-of-sample test uses real EN 2026 fixtures. These data and
calibrations are independent of the newly populated admission cutoffs.

## Prediction review fixes

- Occupied seats are validated and published. The 56 current Sibiu rows with vacancies
  are excluded from numeric admission probabilities and threshold-cleared counts.
- Missing cutoff and unknown occupancy no longer imply an open course.
- The estimator takes overall annual averages, equally weighted, and explicitly
  refuses mother-tongue-paper candidates; direct official media entry remains.
- Grade V–VIII flows select the corresponding admission year. Annual cutoff
  variance accumulates over the forecast horizon.
- Regression tests cover occupancy, missing marks, four-year uncertainty, the
  overall-average calibration input, and unsupported mother-tongue candidates.

## Interface reliability and evidence wording — 2026-09-16

- Admission bands are labelled as indicative; the explanation distinguishes
  the model's nominal 80% interval from the measured 46.68% held-out coverage.
  Revised 2027 bands are explicitly described as independently unvalidated.
  The strongest displayed label is now “favorabil în model”, not “aproape sigur”.
- County changes hide old results while loading. Only the latest request may
  publish data or errors; failed loads offer retry and allow another selection.
- Offline regression tests cover stale successes, stale failures, and retry.
  Browser checks exercised delayed responses, HTTP failure, mark changes during
  failure, successful retry, and desktop/360px mobile layouts.
- A further archive check found a search-indexed 2024 Brașov allocation page,
  but direct retrieval timed out, as did the 2023 Sibiu allocation page.
  No additional historical snapshots were verified or published.

## Input and publication integrity — 2026-09-16

- Direct admission averages must be within 1–10. Decimal digits are truncated
  to integer hundredths before scoring; values such as 9.86 retain their exact
  hundredth, while 9.855 becomes 9.85.
- Downloaded county datasets must match the requested index entry's county,
  year, provenance, and row count as well as the shared schema.
- Emission stages a complete generation on the destination filesystem before
  replacing the output directory. Installation failures restore the previous
  directory; if restoration itself fails, the staging directory retains the
  backup under `previous` for manual recovery. Successful emission removes
  obsolete files. Run emission against build inputs, not a live serving
  directory: the portable two-rename swap has a brief gap and does not provide
  crash-atomic publication.
- Offline regression tests cover input bounds and truncation, index mismatches,
  staging failure, installation rollback, and removal of obsolete files.

## Saved preferences and historical comparison — 2026-09-21

- Families can add courses across counties to an ordered shortlist, move or
  remove them, and print the list. Grade changes and catalog sorting do not
  change preference order. Local browser storage retains only selected course
  snapshots; no account, analytics, or external runtime requests are added.
- Each selection preserves its county, year, option code, provenance, source
  links, publication timestamp, seats, occupancy, and last admitted grade.
  The comparison uses unambiguous course identities across comparable years,
  never option codes alone. Missing historical matches are explicitly noted.
- Saved snapshots remain historical copies, not a live admission offer or
  an official application form. Users must verify target-year codes, seats,
  and eligibility. Storage errors are surfaced; printing remains available.
- Catalog rows expose the same historical comparison and source links.
  The shared chart now covers the full 1–10 admission-grade range.

## Empirical spread floor — 2026-12-15

- Short-history forecasts now widen each course's band to at least the spread
  measured on the 1,504 official 2025 to 2026 changes at that cutoff level:
  about ±1.35 below 8.00, narrowing to ±0.30 above 9.50. The county fit still
  applies when it is wider. See `docs/MODEL.md` and
  `app/src/model/calibration.ts`.
- A 2025-only forecast now covers 81.72% of 2026 cutoffs (46.68% before), and
  81.05% when the floor is refitted without the scored county. Both figures use
  2026 outcomes to set the width, and all counties share one national exam, so
  neither is an independent validation. That comes with the 2027 allocation.
- The interface shows the range of band widths across the county and states the
  in-sample caveat. `just model-audit` prints the three coverage figures and
  the table; `pipeline/test/calibration.test.ts` recomputes the table from the
  published data and pins the figures.
- Dependencies were updated the same day: `vitest` 3 to 5 and in-range updates
  elsewhere. Four moderate `glob`/`minimatch` advisories remain under
  `workbox-build`, which has no fixed release.

## Interface split and browser tests — 2026-12-15

- `app/src/main.ts` now holds layout, state and events only. Rows and groups,
  the estimator panel, DOM helpers and wording moved to `app/src/ui/`. What the
  page says for a media (verdict, band range, grouping, ordering, filtering,
  admission year) is in `ui/summary.ts`, which has no DOM and is covered by
  `pipeline/test/ui-summary.test.ts`. Behaviour and wording are unchanged.
- `app/e2e/smoke.spec.ts` drives the production build in Chromium at desktop
  and phone sizes: a typed average, input bounds and truncation, search and
  filiera filters, the saved list across a reload, the estimator, a failed
  county load with retry, and an offline reload under the service worker.
  `just e2e` runs it; CI runs it after the build. It replaces the manual
  browser checks noted above.

## Sibiu as the opening county — 2026-12-15

- The app opens on Sibiu, where the school estimator's pilot runs, instead of
  the first county alphabetically. A county chosen from the list is remembered
  in this browser's local storage and reopened on the next visit; without
  storage the page still opens on Sibiu.
- Mixed-case school names from the 2026 source capitalize connecting words
  ("Samuel Von Brukenthal", "Școala Națională De Gaz"). The page lowers them
  for display only; published data keeps the source spelling, and names
  published entirely in capitals are unchanged.
- `initialCounty` and `schoolDisplayName` in `app/src/ui/text.ts` are covered by
  `pipeline/test/ui-summary.test.ts`; a browser test covers the opening county
  and the reload.

## Unverified 2024 Sibiu cutoffs — 2026-12-15

- `app/public/data/v1/2024/SB.json` holds 71 cutoffs for 2024, copied from the
  previous-year (`uma`) column of the official 2025 Sibiu table. Its provenance
  is the new value `derived`: published by the ministry, but not read from the
  2024 allocation and not checked against it.
- Evidence for the column: in the 2025 Sibiu table it tracks the 2025 cutoffs
  (correlation 0.97 on 63 filled courses, median difference 0.48). Evidence
  against trusting it in general: the same column in the 2026 tables matches the
  real 2025 cutoff for 0 of 29 matched Sibiu courses and 4 of 1,476 nationally.
  `DERIVED_PREVIOUS_YEAR` in `pipeline/src/archive.ts` therefore names the one
  table used; no other county or year is derived.
- Derived rows carry no seats or occupancy (`seats: null`, allowed only for this
  provenance) and reuse the 2025 option code as a key, which the page does not
  show. Three 2025 courses without a previous-year value are omitted.
- `fitCutoffModel` drops derived datasets, so every forecast, band and pinned
  calibration figure is unchanged. The year appears only under “Istoric și
  surse” and in saved lists, marked “neverificat”, with a note under the list.
- The ministry site reset every connection from the build environment on this
  date, so the real 2023 and 2024 tables were not retrieved. Replace this file
  with an official snapshot if one is harvested.
- Re-emission restamped `generatedAt` on all published files; their rows are
  byte-identical to the previous generation.
