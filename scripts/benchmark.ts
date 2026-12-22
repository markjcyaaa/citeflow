import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import {
  authorsLikelySame,
  buildDocumentFromText,
  defaultCitationStyleRegistry,
  extractBibEntries,
  getBodySegments,
  normalizeDoi,
  normalizeTitle,
  parseReferenceText,
  verifyEntryWith,
} from '../packages/core/src/index';
import type { BibEntry, ParsedBibFields, ProviderQuery, VerificationRecord } from '../packages/core/src/index';
import { loadConfig } from '../apps/server/src/config';
import { createRuntime } from '../apps/server/src/runtime';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const fixturesDir = path.join(rootDir, 'fixtures');
const ACTIVE_PROVIDERS = ['crossref', 'openalex'];
const VERDICT_CLASSES = ['verified', 'minor_diff', 'conflict', 'unmatched'] as const;

interface DatasetEntry {
  id: string;
  rawText: string;
  fields: ParsedBibFields;
  labels: {
    style: 'numeric' | 'author_year';
    verdict: 'verified' | 'minor_diff' | 'conflict' | 'unmatched';
    mutation: string;
    expectedDiffFields: string[];
    expectedFields?: ParsedBibFields;
    citation: { raw: string; expectStatus: 'linked' };
    negativeCitation: { raw: string; expectStatus: 'missing_bib' };
  };
}

interface DatasetFile {
  version: string;
  generatedAt: string;
  source: string;
  total: number;
  entries: DatasetEntry[];
}

function parseEntry(entry: DatasetEntry): { checks: Record<string, boolean>; allOk: boolean } {
  const parsed = parseReferenceText(entry.rawText);
  const expected = entry.labels.expectedFields ?? entry.fields;
  const checks: Record<string, boolean> = {
    doi: (normalizeDoi(parsed.doi) ?? '') === (normalizeDoi(expected.doi) ?? ''),
    title: normalizeTitle(parsed.title) === normalizeTitle(expected.title),
    authors:
      (parsed.authors ?? []).length === (expected.authors ?? []).length &&
      (parsed.authors ?? []).every((a, i) => authorsLikelySame(a, (expected.authors ?? [])[i])),
    year: parsed.year === expected.year,
    venue: normalizeTitle(parsed.venue) === normalizeTitle(expected.venue),
  };
  return { checks, allOk: Object.values(checks).every(Boolean) };
}

interface LinkResult {
  styleDetected: string;
  styleOk: boolean;
  positiveOk: boolean;
  negativeOk: boolean;
  detail: string;
}

function evaluateLinking(entry: DatasetEntry): LinkResult {
  const isNumeric = entry.labels.style === 'numeric';
  const refLine = isNumeric ? '[1] ' + entry.rawText : entry.rawText;
  const bodyLine =
    'Background paragraph with citation ' +
    entry.labels.citation.raw +
    ' and a phantom citation ' +
    entry.labels.negativeCitation.raw +
    '.';
  const text = bodyLine + '\n\nReferences\n' + refLine;
  const doc = buildDocumentFromText(text, 'bench-' + entry.id + '.txt', 'text/plain');
  const bibs = extractBibEntries(doc.segments);
  const body = getBodySegments(doc.segments);
  const detected = defaultCitationStyleRegistry.detect(body);
  const styleOk = detected.styleId === entry.labels.style;
  const plugin = defaultCitationStyleRegistry.get(detected.styleId) ?? defaultCitationStyleRegistry.get('numeric')!;
  const inText = plugin.extractInText(body);
  const links = plugin.link(inText, bibs);
  const pos = links[0];
  const neg = links[1];
  const positiveOk = !!pos && pos.status === 'linked' && !!bibs[0] && pos.bibEntryIds[0] === bibs[0].id;
  const negativeOk = !!neg && neg.status === 'missing_bib';
  const detail =
    'bibs=' + bibs.length +
    ' cites=' + inText.length +
    ' pos=' + (pos ? pos.status : 'none') +
    ' neg=' + (neg ? neg.status : 'none') +
    ' detected=' + detected.styleId;
  return { styleDetected: detected.styleId, styleOk, positiveOk, negativeOk, detail };
}

function pct(n: number): string {
  return (n * 100).toFixed(1) + '%';
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function printTable(headers: string[], rows: string[][]): void {
  const widths = headers.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length)));
  const line = (cells: string[]): string => cells.map((c, i) => (c ?? '').padEnd(widths[i])).join('  ');
  console.log(line(headers));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of rows) console.log(line(r));
}

async function main(): Promise<void> {
  const datasetPath = path.join(fixturesDir, 'benchmark-dataset.json');
  const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8')) as DatasetFile;
  const entries = dataset.entries;
  if (entries.length !== 30) {
    console.warn('Warning: expected 30 entries, found ' + entries.length);
  }
  console.log('CiteFlow benchmark — ' + entries.length + ' labeled entries from fixtures/benchmark-dataset.json');

  // 1) Parsing accuracy (pure parser vs labeled fields).
  const parseResults = entries.map((e) => parseEntry(e));
  const fields = ['doi', 'title', 'authors', 'year', 'venue'];
  const fieldAccuracy: Record<string, number> = {};
  for (const f of fields) {
    fieldAccuracy[f] = parseResults.filter((r) => r.checks[f]).length / entries.length;
  }
  const totalFieldChecks = entries.length * fields.length;
  const correctFieldChecks = parseResults.reduce((acc, r) => acc + fields.filter((f) => r.checks[f]).length, 0);
  const fullRecords = parseResults.filter((r) => r.allOk).length;

  // 2) Linking accuracy.
  const linkResults = entries.map((e) => evaluateLinking(e));
  const styleOkCount = linkResults.filter((l) => l.styleOk).length;
  const posOkCount = linkResults.filter((l) => l.positiveOk).length;
  const negOkCount = linkResults.filter((l) => l.negativeOk).length;
  const linkTotal = entries.length * 2;
  const linkCorrect = posOkCount + negOkCount;
  const byStyle: Record<string, { total: number; correct: number; accuracy: number }> = {};
  for (const style of ['numeric', 'author_year']) {
    let total = 0;
    let correct = 0;
    entries.forEach((e, i) => {
      if (e.labels.style !== style) return;
      total += 2;
      if (linkResults[i].positiveOk) correct += 1;
      if (linkResults[i].negativeOk) correct += 1;
    });
    byStyle[style] = { total, correct, accuracy: total > 0 ? correct / total : 0 };
  }

  // 3) Verdicts against the live dual-source runtime.
  const config = loadConfig({ nodeEnv: 'development', cacheTtlMs: -1 });
  const runtime = createRuntime(config);
  const totalRequests = (): number =>
    ACTIVE_PROVIDERS.reduce((acc, id) => acc + (runtime.stats(id)?.requests ?? 0), 0);

  const entryReports: Array<Record<string, unknown>> = [];
  const providerErrors: string[] = [];
  const confusion: Record<string, Record<string, number>> = {};
  for (const c of [...VERDICT_CLASSES, 'error']) {
    confusion[c] = {};
    for (const c2 of [...VERDICT_CLASSES, 'error']) confusion[c][c2] = 0;
  }
  const latencies: number[] = [];
  const apiCallsList: number[] = [];
  const logicalCallsList: number[] = [];

  for (let i = 0; i < entries.length; i += 1) {
    const item = entries[i];
    const bibEntry: BibEntry = {
      id: item.id,
      rawText: item.rawText,
      fields: item.fields,
      dedupeKey: item.id,
      segmentId: 'bench',
    };
    let record: VerificationRecord | undefined;
    let latencyMs = 0;
    let apiCalls = 0;
    let logicalQueries = 0;
    let attempts = 0;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      attempts = attempt;
      const before = totalRequests();
      const started = performance.now();
      const outcome = await verifyEntryWith(
        bibEntry,
        (q: ProviderQuery) => runtime.query({ providerId: q.providerId, op: q.op, doi: q.doi, title: q.title, authors: q.authors, year: q.year, limit: q.limit }) as Promise<never>,
        { activeProviderIds: ACTIVE_PROVIDERS },
      );
      latencyMs += Math.round(performance.now() - started);
      apiCalls += totalRequests() - before;
      logicalQueries += outcome.queries.length;
      record = outcome.record;
      if (record.verdict !== 'error') break;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const finalRecord: VerificationRecord = record as VerificationRecord;
    const actual = finalRecord.verdict;
    const expected = item.labels.verdict;
    confusion[expected][actual] = (confusion[expected][actual] ?? 0) + 1;
    if (actual === 'error') {
      providerErrors.push(item.id + ': ' + (finalRecord.noteCode ?? 'error'));
    }
    latencies.push(latencyMs);
    apiCallsList.push(apiCalls);
    logicalCallsList.push(logicalQueries);
    const parseR = parseResults[i];
    const linkR = linkResults[i];
    console.log(
      '[' + String(i + 1).padStart(2, '0') + '/' + entries.length + '] ' + item.id +
      ' expected=' + expected + ' actual=' + actual +
      (expected === actual ? ' OK' : ' MISMATCH') +
      ' | ' + latencyMs + 'ms | calls=' + apiCalls + ' | ' + item.labels.mutation +
      (attempts > 1 ? ' | retries=' + (attempts - 1) : '') +
      (finalRecord.noteCode ? ' | noteCode=' + finalRecord.noteCode : ''),
    );
    entryReports.push({
      id: item.id,
      style: item.labels.style,
      mutation: item.labels.mutation,
      expectedVerdict: expected,
      actualVerdict: actual,
      correct: expected === actual,
      noteCode: finalRecord.noteCode ?? null,
      attempts,
      latencyMs,
      apiCalls,
      logicalQueries,
      parseOk: parseR.allOk,
      parseChecks: parseR.checks,
      linkPositiveOk: linkR.positiveOk,
      linkNegativeOk: linkR.negativeOk,
      styleDetected: linkR.styleDetected,
      styleOk: linkR.styleOk,
    });
  }

  // Metrics.
  const correctVerdicts = entries.filter((e, i) => e.labels.verdict === entryReports[i].actualVerdict).length;
  const verdictAccuracy = correctVerdicts / entries.length;
  const perClass: Record<string, { support: number; tp: number; fp: number; fn: number; precision: number; recall: number; f1: number }> = {};
  let f1Sum = 0;
  for (const c of VERDICT_CLASSES) {
    const tp = entries.filter((e, i) => e.labels.verdict === c && entryReports[i].actualVerdict === c).length;
    const fp = entries.filter((e, i) => e.labels.verdict !== c && entryReports[i].actualVerdict === c).length;
    const fn = entries.filter((e, i) => e.labels.verdict === c && entryReports[i].actualVerdict !== c).length;
    const support = tp + fn;
    const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
    const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
    const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
    perClass[c] = { support, tp, fp, fn, precision, recall, f1 };
    f1Sum += f1;
  }
  const macroF1 = f1Sum / VERDICT_CLASSES.length;

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const avgLatencyMs = Math.round(mean(latencies));
  const p50LatencyMs = percentile(sortedLat, 50);
  const p95LatencyMs = percentile(sortedLat, 95);
  const avgApiCallsPerEntry = Math.round(mean(apiCallsList) * 100) / 100;
  const totalApiCalls = apiCallsList.reduce((a, b) => a + b, 0);
  const avgLogicalQueriesPerEntry = Math.round(mean(logicalCallsList) * 100) / 100;

  const report = {
    generatedAt: new Date().toISOString(),
    dataset: { file: 'fixtures/benchmark-dataset.json', version: dataset.version, total: entries.length },
    parsing: {
      fieldAccuracy,
      correctFields: correctFieldChecks,
      totalFields: totalFieldChecks,
      overallFieldAccuracy: correctFieldChecks / totalFieldChecks,
      fullRecords,
      fullRecordAccuracy: fullRecords / entries.length,
    },
    linking: {
      styleDetectionAccuracy: styleOkCount / entries.length,
      positiveAccuracy: posOkCount / entries.length,
      negativeAccuracy: negOkCount / entries.length,
      overallAccuracy: linkCorrect / linkTotal,
      correct: linkCorrect,
      total: linkTotal,
      byStyle,
    },
    verdicts: {
      accuracy: verdictAccuracy,
      correct: correctVerdicts,
      total: entries.length,
      macroF1,
      perClass,
      confusionMatrix: confusion,
    },
    performance: {
      avgLatencyMs,
      p50LatencyMs,
      p95LatencyMs,
      avgApiCallsPerEntry,
      totalApiCalls,
      avgLogicalQueriesPerEntry,
    },
    providerErrors,
    entries: entryReports,
  };

  console.log('');
  console.log('=== Parsing accuracy ===');
  printTable(
    ['Field', 'Accuracy'],
    fields.map((f) => [f, pct(fieldAccuracy[f])]).concat([
      ['all fields', pct(correctFieldChecks / totalFieldChecks)],
      ['full record', pct(fullRecords / entries.length)],
    ]),
  );

  console.log('');
  console.log('=== Linking accuracy ===');
  printTable(
    ['Metric', 'Score'],
    [
      ['style detection', pct(styleOkCount / entries.length)],
      ['positive citation (linked)', pct(posOkCount / entries.length)],
      ['negative citation (missing_bib)', pct(negOkCount / entries.length)],
      ['numeric subset', pct(byStyle.numeric.accuracy)],
      ['author-year subset', pct(byStyle.author_year.accuracy)],
      ['overall link accuracy', pct(linkCorrect / linkTotal) + ' (' + linkCorrect + '/' + linkTotal + ')'],
    ],
  );

  console.log('');
  console.log('=== Verdict precision / recall / F1 ===');
  printTable(
    ['Class', 'Support', 'TP', 'FP', 'FN', 'Precision', 'Recall', 'F1'],
    VERDICT_CLASSES.map((c) => {
      const m = perClass[c];
      return [c, String(m.support), String(m.tp), String(m.fp), String(m.fn), pct(m.precision), pct(m.recall), pct(m.f1)];
    }).concat([['macro avg', String(entries.length), '', '', '', '', '', pct(macroF1)]]),
  );
  console.log('overall verdict accuracy: ' + pct(verdictAccuracy) + ' (' + correctVerdicts + '/' + entries.length + ')');

  console.log('');
  console.log('=== Latency & API calls ===');
  printTable(
    ['Metric', 'Value'],
    [
      ['avg latency / entry', avgLatencyMs + ' ms'],
      ['p50 latency', p50LatencyMs + ' ms'],
      ['p95 latency', p95LatencyMs + ' ms'],
      ['avg API calls / entry', String(avgApiCallsPerEntry)],
      ['avg logical provider queries / entry', String(avgLogicalQueriesPerEntry)],
      ['total API calls', String(totalApiCalls)],
    ],
  );

  if (providerErrors.length > 0) {
    console.log('');
    console.log('Provider errors observed during benchmark:');
    for (const e of providerErrors) console.log('  - ' + e);
  }

  const outFile = path.join(fixturesDir, 'benchmark-report.json');
  fs.writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log('');
  console.log('wrote ' + outFile);
  process.exit(providerErrors.length > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
