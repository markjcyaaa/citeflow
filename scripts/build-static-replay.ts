import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDefaultParserRegistry,
  defaultCitationStyleRegistry,
  extractBibEntries,
  getBodySegments,
  queryKey,
  verifyEntryWith,
} from '../packages/core/src/index';
import type { BibEntry, ProviderQuery, ProviderResponse, VerificationRecord } from '../packages/core/src/index';
import { loadConfig } from '../apps/server/src/config';
import { createRuntime } from '../apps/server/src/runtime';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const fixturesDir = path.join(rootDir, 'fixtures');
const ACTIVE_PROVIDERS = ['crossref', 'openalex'];

interface DemoFixture {
  id: string;
  name: string;
  body: string;
  references: string;
}

function stripResponse(resp: ProviderResponse): ProviderResponse {
  const clone: ProviderResponse = JSON.parse(JSON.stringify(resp));
  const out: ProviderResponse = {
    providerId: clone.providerId,
    ok: clone.ok,
    status: clone.status,
    latencyMs: clone.latencyMs,
    fetchedAt: clone.fetchedAt,
    candidates: (clone.candidates ?? []).map((c) => {
      const { raw: _raw, ...rest } = c;
      return rest;
    }),
  };
  if (clone.errorCode) out.errorCode = clone.errorCode;
  if (clone.errorParams) out.errorParams = clone.errorParams;
  return out;
}

function rank(resp: ProviderResponse): number {
  if (resp.status === 'ok') return 3;
  if (resp.status === 'not_found') return 2;
  return 1;
}

async function main(): Promise<void> {
  const registry = createDefaultParserRegistry();
  const entries: Array<{ source: string; entry: BibEntry }> = [];

  const demoFile = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'demo-fixtures.json'), 'utf8')) as { fixtures: DemoFixture[] };
  for (const demo of demoFile.fixtures) {
    const combined = demo.body.trim() + '\n\nReferences\n' + demo.references.trim();
    const doc = await registry.parse({ text: combined, fileName: 'demo-' + demo.id + '.txt' });
    const body = getBodySegments(doc.segments);
    const style = defaultCitationStyleRegistry.detect(body);
    const bibs = extractBibEntries(doc.segments);
    console.log('demo ' + demo.id + ': entries=' + bibs.length + ' style=' + style.styleId);
    for (const entry of bibs) entries.push({ source: 'demo:' + demo.id, entry });
  }

  for (const fileName of ['sample-numeric-paper.docx', 'sample-author-year-paper.docx']) {
    const buffer = fs.readFileSync(path.join(fixturesDir, fileName));
    const doc = await registry.parse({ buffer, fileName });
    const body = getBodySegments(doc.segments);
    const style = defaultCitationStyleRegistry.detect(body);
    const bibs = extractBibEntries(doc.segments);
    console.log('sample ' + fileName + ': entries=' + bibs.length + ' style=' + style.styleId);
    for (const entry of bibs) entries.push({ source: 'sample:' + fileName, entry });
  }

  const config = loadConfig({ nodeEnv: 'development' });
  const runtime = createRuntime(config);
  const responses: Record<string, ProviderResponse> = {};
  const failures: string[] = [];
  let requestCount = 0;

  const queryFn = async (q: ProviderQuery): Promise<ProviderResponse> => {
    requestCount += 1;
    const resp = await runtime.query({
      providerId: q.providerId,
      op: q.op,
      doi: q.doi,
      title: q.title,
      authors: q.authors,
      year: q.year,
      limit: q.limit,
    });
    const clean = stripResponse(resp);
    const key = queryKey(q);
    const existing = responses[key];
    if (!existing || rank(clean) > rank(existing)) {
      responses[key] = clean;
    }
    if (rank(clean) === 1) {
      failures.push(key + ' -> ' + clean.status + (clean.errorCode ? ':' + clean.errorCode : ''));
    }
    return clean;
  };

  const verdicts: Record<string, number> = {};
  for (let i = 0; i < entries.length; i += 1) {
    const { source, entry } = entries[i];
    const auto = await verifyEntryWith(entry, queryFn, { activeProviderIds: ACTIVE_PROVIDERS });
    verdicts[auto.record.verdict] = (verdicts[auto.record.verdict] ?? 0) + 1;
    // Record title-based re-query path so "Re-query by Title" works in Static Replay Mode.
    await verifyEntryWith(entry, queryFn, { activeProviderIds: ACTIVE_PROVIDERS, forceTitleSearch: true });
    const title = (entry.fields.title ?? entry.rawText).slice(0, 60).replace(/\s+/g, ' ');
    console.log('[' + String(i + 1).padStart(2, '0') + '/' + entries.length + '] ' + source + ' ' + entry.id + ' -> ' + auto.record.verdict + (auto.record.noteCode ? ' (' + auto.record.noteCode + ')' : '') + ' | ' + title);
  }

  const keys = Object.keys(responses).sort();
  const sorted: Record<string, ProviderResponse> = {};
  for (const k of keys) sorted[k] = responses[k];
  const outFile = path.join(fixturesDir, 'static-replay.json');
  const payload = {
    generatedAt: new Date().toISOString(),
    responses: sorted,
  };
  fs.writeFileSync(outFile, JSON.stringify(payload, null, 2) + '\n', 'utf8');

  console.log('---');
  console.log('entries=' + entries.length + ' -> ' + JSON.stringify(verdicts));
  console.log('queries executed=' + requestCount + ' unique replay keys=' + keys.length);
  console.log('wrote ' + outFile + ' (' + fs.statSync(outFile).size + ' bytes)');
  if (failures.length > 0) {
    console.error('FAILURES (' + failures.length + '):');
    for (const f of failures) console.error('  ' + f);
    process.exitCode = 1;
  }
  process.exit(process.exitCode ?? 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
