import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeDoi,
  normalizeTitle,
  parseReferenceText,
  toInitialsAuthor,
} from '../packages/core/src/index';
import type { ParsedBibFields } from '../packages/core/src/index';
import { loadConfig } from '../apps/server/src/config';
import { createRuntime } from '../apps/server/src/runtime';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const fixturesDir = path.join(rootDir, 'fixtures');

const WORKS: Record<string, string> = {
  dzyabura: '10.1287/mksc.2018.1144',
  zheng: '10.1287/mksc.2024.1121',
  chinchanachokchai: '10.1016/j.jretconser.2021.102528',
  lecun: '10.1038/nature14539',
  devlin: '10.18653/v1/n19-1423',
  he: '10.1109/cvpr.2016.90',
  koren: '10.1109/mc.2009.263',
  landis: '10.2307/2529310',
  davis: '10.2307/249008',
  preacher: '10.3758/brm.40.3.879',
  breiman: '10.1023/A:1010933404324',
  gioia: '10.1177/1094428112452151',
  goncalves: '10.1016/j.jbusres.2024.114974',
  podsakoff: '10.1037/0021-9010.88.5.879',
};

interface GroundWork {
  doi: string;
  title: string;
  authors: string[];
  year: number;
  venue: string;
}

function toUserAuthor(author: string): string {
  const idx = author.indexOf(',');
  if (idx === -1) return author.trim();
  const family = author.slice(0, idx).trim();
  const given = author.slice(idx + 1).replace(/\([^)]*\)/g, ' ').trim();
  return toInitialsAuthor(family, given);
}

function firstSurname(author: string | undefined): string {
  if (!author) return '';
  const idx = author.indexOf(',');
  return (idx === -1 ? author : author.slice(0, idx)).trim();
}

function formatAuthorList(authors: string[]): string {
  const list = authors.filter(Boolean);
  if (list.length === 0) return 'Anonymous';
  if (list.length === 1) return list[0];
  if (list.length === 2) return list[0] + ', & ' + list[1];
  return list.slice(0, -1).join(', ') + ', & ' + list[list.length - 1];
}

function formatReference(fields: ParsedBibFields): string {
  const authors = formatAuthorList(fields.authors ?? []);
  const title = (fields.title ?? '').trim();
  const titleSent = /[.?!]$/.test(title) ? title : title + '.';
  const venue = (fields.venue ?? '').trim();
  const venueSent = venue && !/[.]$/.test(venue) ? venue + '.' : venue;
  let raw = authors + ' (' + String(fields.year ?? 'n.d.') + '). ' + titleSent + ' ' + venueSent;
  if (fields.doi) raw += ' https://doi.org/' + fields.doi;
  return raw.replace(/\s+/g, ' ').trim();
}

function cloneFields(fields: ParsedBibFields): ParsedBibFields {
  const out: ParsedBibFields = {};
  if (fields.doi) out.doi = fields.doi;
  if (fields.title) out.title = fields.title;
  if (fields.authors) out.authors = [...fields.authors];
  if (fields.year != null) out.year = fields.year;
  if (fields.venue) out.venue = fields.venue;
  return out;
}

type Style = 'numeric' | 'author_year';
type Verdict = 'verified' | 'minor_diff' | 'conflict' | 'unmatched';

interface ItemSpec {
  group: Verdict;
  style: Style;
  mutation: string;
  fields: ParsedBibFields;
}

interface DatasetEntry {
  id: string;
  rawText: string;
  fields: ParsedBibFields;
  labels: {
    style: Style;
    verdict: Verdict;
    mutation: string;
    expectedDiffFields: string[];
    /** Canonical fields derived from Crossref ground truth before parsing (non-circular parsing labels). */
    expectedFields: ParsedBibFields;
    citation: { raw: string; expectStatus: 'linked' };
    negativeCitation: { raw: string; expectStatus: 'missing_bib' };
  };
}

function buildCitation(fields: ParsedBibFields, style: Style): { raw: string; negative: string } {
  if (style === 'numeric') return { raw: '[1]', negative: '[99]' };
  const authors = fields.authors ?? [];
  const first = firstSurname(authors[0]);
  const year = String(fields.year ?? '');
  let raw: string;
  if (authors.length <= 1) raw = '(' + first + ', ' + year + ')';
  else if (authors.length === 2) raw = '(' + first + ' & ' + firstSurname(authors[1]) + ', ' + year + ')';
  else raw = '(' + first + ' et al., ' + year + ')';
  return { raw, negative: '(Nobody, 2099)' };
}

function buildEntries(works: Record<string, GroundWork>): ItemSpec[] {
  const specs: ItemSpec[] = [];
  const base = (key: string): ParsedBibFields => {
    const w = works[key];
    if (!w) throw new Error('Unknown work ' + key);
    return cloneFields({ doi: w.doi, title: w.title, authors: [...w.authors], year: w.year, venue: w.venue });
  };
  const push = (group: Verdict, style: Style, mutation: string, fields: ParsedBibFields, expectedDiffFields: string[] = []): void => {
    specs.push({ group, style, mutation, fields: { ...fields, __diff: expectedDiffFields } as ParsedBibFields });
  };

  // 10 verified entries (metadata constructed from Crossref ground truth, matching OpenAlex).
  push('verified', 'numeric', 'exact_metadata', base('dzyabura'));
  push('verified', 'author_year', 'exact_metadata', base('zheng'));
  push('verified', 'numeric', 'exact_metadata', base('chinchanachokchai'));
  push('verified', 'author_year', 'exact_metadata', base('lecun'));
  push('verified', 'numeric', 'exact_metadata', base('he'));
  push('verified', 'author_year', 'exact_metadata', base('koren'));
  push('verified', 'numeric', 'exact_metadata', base('landis'));
  push('verified', 'author_year', 'exact_metadata', base('davis'));
  push('verified', 'numeric', 'exact_metadata', base('preacher'));
  push('verified', 'author_year', 'exact_metadata', base('breiman'));

  // 7 minor_diff entries.
  {
    const f = base('dzyabura');
    f.year = (f.year ?? 0) + 1;
    push('minor_diff', 'numeric', 'year_off_by_one', f, ['year']);
  }
  {
    const f = base('zheng');
    f.venue = (f.venue ?? '').toLowerCase();
    push('minor_diff', 'author_year', 'venue_casing', f, ['venue']);
  }
  {
    const f = base('lecun');
    f.authors = [...(f.authors ?? []), 'Additional, A.'];
    push('minor_diff', 'numeric', 'author_count_diff', f, ['authors']);
  }
  {
    const f = base('devlin');
    f.venue = 'Proceedings of the 2019 Conference of the North American Chapter of the Association for Computational Linguistics: Human Language Technologies';
    push('minor_diff', 'author_year', 'venue_variant', f, ['venue']);
  }
  {
    const f = base('koren');
    f.title = (f.title ?? '').toLowerCase();
    push('minor_diff', 'numeric', 'title_casing', f, ['title']);
  }
  {
    const f = base('goncalves');
    delete f.doi;
    f.title = (f.title ?? '').replace('Myself', 'myself').replace('My AI', 'my AI');
    push('minor_diff', 'author_year', 'missing_doi_and_title_casing', f, ['doi', 'title']);
  }
  {
    const f = base('podsakoff');
    push('minor_diff', 'numeric', 'title_trailing_period', f, ['title']);
  }

  // 8 conflict entries.
  {
    const f = base('dzyabura');
    f.doi = works.koren.doi;
    push('conflict', 'author_year', 'wrong_doi', f, ['doi', 'title', 'authors', 'year', 'venue']);
  }
  {
    const f = base('koren');
    f.doi = works.davis.doi;
    push('conflict', 'numeric', 'wrong_doi', f, ['doi', 'title', 'authors', 'year', 'venue']);
  }
  {
    const f = base('landis');
    f.doi = works.preacher.doi;
    push('conflict', 'author_year', 'wrong_doi', f, ['doi', 'title', 'authors', 'year', 'venue']);
  }
  {
    const f = base('zheng');
    f.year = (f.year ?? 0) + 3;
    push('conflict', 'numeric', 'year_mismatch', f, ['year']);
  }
  {
    const f = base('davis');
    f.year = (f.year ?? 0) - 4;
    push('conflict', 'author_year', 'year_mismatch', f, ['year']);
  }
  {
    const f = base('lecun');
    f.authors = ['Fabricated, Z.', ...(f.authors ?? []).slice(1)];
    push('conflict', 'numeric', 'author_mismatch', f, ['authors']);
  }
  {
    const f = base('koren');
    f.authors = ['Anonymous, A.', ...(f.authors ?? []).slice(1)];
    push('conflict', 'author_year', 'author_mismatch', f, ['authors']);
  }
  {
    const f = base('davis');
    f.title = 'Deep Residual Learning for Image Recognition';
    push('conflict', 'numeric', 'title_mismatch', f, ['title']);
  }

  // 5 unmatched entries (fake DOIs and no-result titles).
  const fake = (n: number, title: string, authors: string[], year: number, venue: string, withDoi: boolean): ParsedBibFields => {
    const f: ParsedBibFields = { title, authors, year, venue };
    if (withDoi) f.doi = '10.99999/citeflow-unmatched-00' + n;
    return f;
  };
  push('unmatched', 'author_year', 'fake_doi', fake(1, 'Neural architectures for synthetic citation auditing', ['Nobody, A.', 'Ghost, B.'], 2024, 'Journal of Fictional Studies', true));
  push('unmatched', 'numeric', 'fake_doi', fake(2, 'A survey of imaginary reference verification pipelines', ['Phantom, C.'], 2023, 'Annals of Unpublished Results', true));
  push('unmatched', 'author_year', 'fake_doi', fake(3, 'Deterministic hallucination detection in bibliographic databases', ['Mirage, D.', 'Illusion, E.'], 2022, 'Transactions on Speculative Computing', true));
  push('unmatched', 'numeric', 'no_result_title', fake(4, 'Quantum xylophone governance in synthetic archives', ['Nobody, A.'], 2024, 'Journal of Fictional Studies', false));
  push('unmatched', 'author_year', 'no_result_title', fake(5, 'Unmapped hypergraph taxonomy of fictional research artifacts', ['Phantom, C.'], 2023, 'Annals of Unpublished Results', false));

  return specs;
}

async function fetchWorks(): Promise<Record<string, GroundWork>> {
  const config = loadConfig({ nodeEnv: 'development' });
  const runtime = createRuntime(config);
  const out: Record<string, GroundWork> = {};
  for (const [key, doi] of Object.entries(WORKS)) {
    const resp = await runtime.query({ providerId: 'crossref', op: 'lookupByDoi', doi });
    const cand = resp.candidates[0];
    if (resp.status !== 'ok' || !cand) {
      throw new Error('Crossref lookup failed for ' + key + ' (' + doi + '): ' + resp.status + ' ' + (resp.errorCode ?? ''));
    }
    const authors = (cand.authors ?? []).map(toUserAuthor).filter(Boolean);
    if (!cand.title || cand.year == null || !cand.venue || authors.length === 0) {
      throw new Error('Incomplete Crossref metadata for ' + key + ' (' + doi + ')');
    }
    out[key] = {
      doi: normalizeDoi(cand.doi ?? doi) ?? doi,
      title: cand.title.trim(),
      authors,
      year: cand.year,
      venue: cand.venue.trim(),
    };
    console.log('fetched ' + key + ' -> ' + out[key].year + ' | ' + out[key].venue + ' | ' + authors.length + ' authors');
  }
  return out;
}

async function main(): Promise<void> {
  const works = await fetchWorks();
  const specs = buildEntries(works);
  const entries: DatasetEntry[] = [];
  let idx = 0;
  for (const spec of specs) {
    idx += 1;
    const id = 'bench_' + String(idx).padStart(2, '0');
    const intended = cloneFields(spec.fields);
    const rawText = formatReference(intended);
    const parsed = parseReferenceText(rawText);
    // Ensure the parser recovered core identity fields.
    const problems: string[] = [];
    if ((normalizeDoi(intended.doi) ?? '') !== (normalizeDoi(parsed.doi) ?? '')) problems.push('doi');
    if (intended.year !== parsed.year) problems.push('year');
    if (normalizeTitle(intended.title) !== normalizeTitle(parsed.title)) problems.push('title(parsed=' + parsed.title + ')');
    if ((intended.authors ?? []).length !== (parsed.authors ?? []).length) problems.push('authorCount(' + (parsed.authors ?? []).length + ' vs ' + (intended.authors ?? []).length + ')');
    if (normalizeTitle(intended.venue) !== normalizeTitle(parsed.venue)) problems.push('venue(parsed=' + parsed.venue + ')');
    if (problems.length > 0) {
      throw new Error('Parser roundtrip mismatch for ' + id + ' (' + spec.mutation + '): ' + problems.join(', ') + ' | raw=' + rawText);
    }
    const citation = buildCitation(parsed, spec.style);
    const diffFields = ((spec.fields as unknown as { __diff?: string[] }).__diff ?? []) as string[];
    entries.push({
      id,
      rawText,
      fields: parsed,
      labels: {
        style: spec.style,
        verdict: spec.group,
        mutation: spec.mutation,
        expectedDiffFields: diffFields,
        expectedFields: intended,
        citation: { raw: citation.raw, expectStatus: 'linked' },
        negativeCitation: { raw: citation.negative, expectStatus: 'missing_bib' },
      },
    });
  }

  const payload = {
    version: '1.0',
    generatedAt: new Date().toISOString(),
    source: 'Crossref REST API ground truth (lookupByDoi) via the CiteFlow runtime',
    total: entries.length,
    entries,
  };
  const outFile = path.join(fixturesDir, 'benchmark-dataset.json');
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  const counts: Record<string, number> = {};
  for (const e of entries) counts[e.labels.verdict] = (counts[e.labels.verdict] ?? 0) + 1;
  const styles: Record<string, number> = {};
  for (const e of entries) styles[e.labels.style] = (styles[e.labels.style] ?? 0) + 1;
  console.log('wrote ' + outFile + ' entries=' + entries.length + ' verdicts=' + JSON.stringify(counts) + ' styles=' + JSON.stringify(styles));
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
