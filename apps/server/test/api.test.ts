import { describe, it, expect, afterEach } from 'vitest';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createServerApp } from '../src/app';
import { createLogger } from '../src/logger';
import { FakeProvider, standardFakes, makeWork, TITLE, DOI } from './fakes';
import { normalizeDoi } from '@citeflow/core';
import type { BibEntry, VerificationRecord } from '@citeflow/core';

function entry(id: string, overrides: Partial<BibEntry> = {}): BibEntry {
  return {
    id,
    rawText: 'Dzyabura, D., & Hauser, J. R. (2019). ' + TITLE + '. Marketing Science, 38(3), 417-441. https://doi.org/' + DOI,
    explicitIndex: 1,
    fields: {
      doi: DOI,
      title: TITLE,
      authors: ['Dzyabura, D.', 'Hauser, J. R.'],
      year: 2019,
      venue: 'Marketing Science',
    },
    dedupeKey: 'doi:' + DOI,
    ...overrides,
  };
}

const servers: Server[] = [];

async function startApp(overrides: Record<string, unknown> = {}, providers = standardFakes(), logger?: ReturnType<typeof createLogger>) {
  const { app } = createServerApp(
    {
      nodeEnv: 'test',
      defaultProviderIds: ['crossref', 'openalex'],
      rateLimit: { requestsPerSecond: 1000, concurrency: 1 },
      retry: { maxRetries: 0, baseDelayMs: 0 },
      cacheTtlMs: 60000,
      enableFaultSim: true,
      ...overrides,
    },
    { providers: [providers.crossref, providers.openalex], logger },
  );
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  servers.push(server);
  const port = (server.address() as AddressInfo).port;
  return { base: 'http://127.0.0.1:' + port + '/api/v1', providers };
}

afterEach(async () => {
  while (servers.length > 0) {
    const s = servers.pop()!;
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
});

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json();
  return { status: res.status, json };
}

describe('local server API', () => {
  it('GET /health reports status, latency, circuit state and stats per provider', async () => {
    const { base } = await startApp();
    const res = await fetch(base + '/health');
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.data.status).toBe('ok');
    expect(json.data.providers.crossref).toMatchObject({ providerId: 'crossref', ok: true, circuitState: 'closed', simulatedFault: 'none' });
    expect(json.data.providers.openalex.ok).toBe(true);
    expect(json.data.providers.crossref.stats).toMatchObject({ requests: 0, success: 0, errors: 0 });
    expect(json.data.faults).toEqual({ crossref: 'none', openalex: 'none' });
  });

  it('POST /verify/batch returns normalized dual-source records and deduplicates queries', async () => {
    const { base, providers } = await startApp();
    const e3 = entry('b3', {
      fields: { title: TITLE, authors: ['Dzyabura, D.', 'Hauser, J. R.'], year: 2019, venue: 'Marketing Science' },
      dedupeKey: 'title:' + TITLE,
    });
    const { status, json } = await postJson(base + '/verify/batch', {
      taskId: 'task-1',
      entries: [entry('b1'), entry('b2', { dedupeKey: 'doi:' + DOI + '|dup' }), e3],
    });
    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    const records: VerificationRecord[] = json.data;
    expect(records.length).toBe(3);
    expect(records[0]).toMatchObject({ bibEntryId: 'b1', verdict: 'verified', userAction: 'pending' });
    expect(records[1].bibEntryId).toBe('b2');
    expect(records[1].verdict).toBe('verified');
    expect(Object.keys(records[0].providerResults).sort()).toEqual(['crossref', 'openalex']);
    // Title-only entry: missing DOI -> minor_diff with suggested DOI
    expect(records[2].verdict).toBe('minor_diff');
    expect(records[2].suggestedFields).toEqual({ doi: DOI });
    // Dedupe: b1 and b2 share one DOI lookup per provider; e3 reuses the cached DOI lookup.
    expect(providers.crossref.calls.filter((c) => c.startsWith('lookup:')).length).toBe(1);
    expect(providers.openalex.calls.filter((c) => c.startsWith('lookup:')).length).toBe(1);
    expect(providers.openalex.calls.filter((c) => c.startsWith('search:')).length).toBe(1);
    expect(providers.crossref.calls.filter((c) => c.startsWith('search:')).length).toBe(0);
  });

  it('rejects invalid payloads and batches above maxBatchEntries', async () => {
    const { base } = await startApp({ maxBatchEntries: 2 });
    const invalid = await postJson(base + '/verify/batch', { taskId: 't' });
    expect(invalid.status).toBe(400);
    expect(invalid.json).toMatchObject({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    const tooMany = await postJson(base + '/verify/batch', { taskId: 't', entries: [entry('a'), entry('b'), entry('c')] });
    expect(tooMany.status).toBe(400);
    expect(tooMany.json).toMatchObject({ ok: false, error: { code: 'TOO_MANY_ENTRIES' } });
    const unknown = await postJson(base + '/verify/batch', { taskId: 't', entries: [entry('a')], providerIds: ['nope'] });
    expect(unknown.status).toBe(400);
    expect(unknown.json.error.code).toBe('UNKNOWN_PROVIDER');
  });

  it('POST /verify/single supports title-based re-query without losing the user DOI', async () => {
    const { base, providers } = await startApp();
    const { status, json } = await postJson(base + '/verify/single', { entry: entry('b1'), strategy: 'title' });
    expect(status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.data.verdict).toBe('verified');
    expect(json.data.bibEntryId).toBe('b1');
    expect(providers.openalex.calls.some((c) => c.startsWith('search:'))).toBe(true);
    expect(providers.openalex.calls.some((c) => c.startsWith('lookup:'))).toBe(false);
    expect(providers.crossref.calls.some((c) => c.startsWith('lookup:'))).toBe(true);
    const def = await postJson(base + '/verify/single', { entry: entry('b2') });
    expect(def.json.data.verdict).toBe('verified');
    expect(providers.openalex.calls.some((c) => c.startsWith('lookup:'))).toBe(true);
  });

  it('fault endpoint drives circuit breaker without crashing healthy providers', async () => {
    const anyCrossref = new FakeProvider('crossref', { lookup: async (doi) => [makeWork('crossref', { doi: normalizeDoi(doi) ?? doi })] });
    const anyOpenAlex = new FakeProvider('openalex', { lookup: async (doi) => [makeWork('openalex', { doi: normalizeDoi(doi) ?? doi })] });
    const { base } = await startApp({}, { crossref: anyCrossref, openalex: anyOpenAlex });
    const toggle = await postJson(base + '/debug/fault', { providerId: 'openalex', fault: 'timeout' });
    expect(toggle.status).toBe(200);
    expect(toggle.json.data.faults.openalex).toBe('timeout');

    const entries = Array.from({ length: 6 }, (_, i) => {
      const d = '10.1287/mksc.2018.900' + i;
      return entry('b' + i, {
        fields: { doi: d, title: TITLE, authors: ['Dzyabura, D.', 'Hauser, J. R.'], year: 2019, venue: 'Marketing Science' },
        dedupeKey: 'doi:' + d,
      });
    });
    const { json } = await postJson(base + '/verify/batch', { taskId: 'outage', entries });
    const records: VerificationRecord[] = json.data;
    expect(records.length).toBe(6);
    for (const r of records) {
      expect(r.verdict).toBe('verified'); // degraded single-source via Crossref
      expect(r.providerResults.crossref.status).toBe('ok');
    }
    expect(records[0].providerResults.openalex.status).toBe('timeout');
    expect(records[4].providerResults.openalex.status).toBe('timeout');
    expect(records[5].providerResults.openalex.status).toBe('circuit_open');

    const health = await (await fetch(base + '/health')).json();
    expect(health.data.providers.openalex.circuitState).toBe('open');
    expect(health.data.providers.openalex.ok).toBe(false);
    expect(health.data.providers.openalex.simulatedFault).toBe('timeout');
    expect(health.data.providers.crossref.ok).toBe(true);
    expect(health.data.status).toBe('ok'); // degraded but at least one healthy provider

    const batchFault = await postJson(base + '/verify/batch', {
      taskId: 'inject-429',
      entries: [entry('bx', { dedupeKey: 'x1' })],
      faultInjection: { crossref: 'rate_limit_429', openalex: 'timeout' },
    });
    expect(batchFault.json.data[0].verdict).toBe('error');

    const reset = await postJson(base + '/debug/fault', { faults: { crossref: 'none', openalex: 'none' } });
    expect(reset.json.data.faults.openalex).toBe('none');
  });

  it('disables fault simulation in production unless explicitly enabled', async () => {
    const { base } = await startApp({ nodeEnv: 'production', enableFaultSim: false });
    const res = await postJson(base + '/debug/fault', { providerId: 'openalex', fault: 'timeout' });
    expect(res.status).toBe(403);
    expect(res.json.error.code).toBe('FAULT_SIM_DISABLED');
  });

  it('never logs API keys or secrets', async () => {
    const lines: string[] = [];
    const secret = 'SECRET_TEST_KEY_12345';
    const logger = createLogger({ level: 'debug', secrets: [secret], sink: (line) => lines.push(line) });
    const { base } = await startApp({ openalexApiKey: secret }, standardFakes(), logger);
    await fetch(base + '/health');
    await postJson(base + '/verify/batch', { taskId: 't', entries: [entry('b1')] });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line).not.toContain(secret);
    }
    const cleaned = logger;
    void cleaned;
    const { redactSecrets, sanitizeUrl } = await import('../src/logger');
    expect(redactSecrets('GET https://api.openalex.org/works?api_key=' + secret + '&x=1', [secret])).not.toContain(secret);
    expect(redactSecrets('key=' + secret, [secret])).toBe('key=***');
    expect(sanitizeUrl('https://api.openalex.org/works?api_key=' + secret + '&mailto=a@b.c')).toContain('api_key=***');
  });

  it('returns JSON errors for unknown routes and handles provider outages as error verdicts', async () => {
    const { base } = await startApp();
    const res = await fetch(base + '/does-not-exist');
    expect(res.status).toBe(404);
    const notFoundBody = await res.json();
    expect(notFoundBody).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(notFoundBody.error).not.toHaveProperty('message');

    const down = await postJson(base + '/verify/batch', {
      taskId: 'down',
      entries: [entry('b1')],
      faultInjection: { crossref: 'server_500', openalex: 'timeout' },
    });
    expect(down.status).toBe(200);
    expect(down.json.data[0].verdict).toBe('error');
    expect(down.json.data[0].noteCode).toBe('provider_failure');
    expect(down.json.data[0].noteParams?.failures).toContain('crossref=error');
    expect(down.json.data[0].noteParams?.failures).toContain('openalex=timeout');
  });

  it('returns unmatched (not error) for unknown DOI across healthy providers', async () => {
    const { base } = await startApp();
    const unknown = entry('u1', {
      fields: { doi: '10.99999/citeflow-unknown', title: TITLE, authors: ['Dzyabura, D.'], year: 2019 },
      dedupeKey: 'doi:10.99999/citeflow-unknown',
    });
    const { json } = await postJson(base + '/verify/batch', { taskId: 'u', entries: [unknown] });
    expect(json.data[0].verdict).toBe('unmatched');
    expect(json.data[0].noteCode).toBe('no_candidates');
    expect(json.data[0].providerResults.crossref.status).toBe('not_found');
    expect(json.data[0].providerResults.openalex.status).toBe('not_found');
  });

  it('supports a provider registry with more than two providers (no hardcoded 2-provider limit)', async () => {
    const fakes = standardFakes();
    const third = new FakeProvider('semantic_scholar', {
      lookup: async () => [makeWork('semantic_scholar')],
    });
    const { app } = createServerApp(
      {
        nodeEnv: 'test',
        defaultProviderIds: ['crossref', 'openalex', 'semantic_scholar'],
        rateLimit: { requestsPerSecond: 1000, concurrency: 1 },
        retry: { maxRetries: 0, baseDelayMs: 0 },
      },
      { providers: [fakes.crossref, fakes.openalex, third] },
    );
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    servers.push(server);
    const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/api/v1';
    const { json } = await postJson(base + '/verify/batch', { taskId: 't3', entries: [entry('b1')] });
    expect(json.data[0].verdict).toBe('verified');
    expect(Object.keys(json.data[0].providerResults).sort()).toEqual(['crossref', 'openalex', 'semantic_scholar']);
  });
});
