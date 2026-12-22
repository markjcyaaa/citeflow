import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { ZodError } from 'zod';
import {
  VerifyBatchRequestSchema,
  VerifySingleRequestSchema,
  queryKey,
  verifyEntryWith,
} from '@citeflow/core';
import type { BibEntry, ProviderResponse, VerificationRecord } from '@citeflow/core';
// BibEntry is used for typed batch entry maps.
import type { ProviderRuntime } from '../runtime';

function zodIssues(err: ZodError): string {
  return err.issues.map((i) => (i.path.length ? i.path.join('.') + ':' : '') + i.code).join('; ');
}

function resolveActiveProviders(
  runtime: ProviderRuntime,
  requested?: string[],
): { ok: true; ids: string[] } | { ok: false; code: string; params?: Record<string, string[]> } {
  if (requested && requested.length > 0) {
    const unknown = requested.filter((id) => !runtime.hasProvider(id));
    if (unknown.length > 0) {
      return { ok: false, code: 'UNKNOWN_PROVIDER', params: { providers: unknown } };
    }
    const ids = Array.from(new Set(requested));
    if (ids.length === 0) return { ok: false, code: 'NO_ACTIVE_PROVIDERS' };
    return { ok: true, ids };
  }
  const ids = runtime.defaultProviderIds;
  if (ids.length === 0) return { ok: false, code: 'NO_ACTIVE_PROVIDERS' };
  return { ok: true, ids };
}

export function createVerifyRouter(runtime: ProviderRuntime): Router {
  const router = Router();

  router.post('/verify/batch', async (req: Request, res: Response, next: NextFunction) => {
    const parsed = VerifyBatchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: { code: 'VALIDATION_ERROR', params: { issues: zodIssues(parsed.error) } } });
      return;
    }
    const { entries, providerIds, faultInjection } = parsed.data;
    if (entries.length > runtime.config.maxBatchEntries) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'TOO_MANY_ENTRIES',
          params: { count: entries.length, max: runtime.config.maxBatchEntries },
        },
      });
      return;
    }
    const active = resolveActiveProviders(runtime, providerIds);
    if (!active.ok) {
      res.status(400).json({ ok: false, error: { code: active.code, ...(active.params ? { params: active.params } : {}) } });
      return;
    }
    if (faultInjection) {
      const unknown = Object.keys(faultInjection).filter((id) => !runtime.hasProvider(id));
      if (unknown.length > 0) {
        res.status(400).json({ ok: false, error: { code: 'UNKNOWN_PROVIDER', params: { providers: unknown } } });
        return;
      }
    }

    const savedFaults = runtime.getFaults();
    try {
      if (faultInjection) runtime.setFaults(faultInjection);
      const dedupe = new Map<string, Promise<ProviderResponse>>();
      const queryFn = (q: { providerId: string; op: 'lookupByDoi' | 'searchByTitle'; doi?: string; title?: string; authors?: string[]; year?: number; limit?: number }): Promise<ProviderResponse> => {
        const key = queryKey(q);
        let pending = dedupe.get(key);
        if (!pending) {
          pending = runtime.query(q);
          dedupe.set(key, pending);
        }
        return pending;
      };
      const records: VerificationRecord[] = new Array(entries.length);
      await Promise.all(
        entries.map(async (entry: BibEntry, index: number) => {
          const { record } = await verifyEntryWith(entry, queryFn, { activeProviderIds: active.ids });
          records[index] = record;
        }),
      );
      res.json({ ok: true, data: records });
    } catch (err) {
      next(err);
    } finally {
      runtime.setFaults(savedFaults);
    }
  });

  router.post('/verify/single', async (req: Request, res: Response, next: NextFunction) => {
    const parsed = VerifySingleRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: { code: 'VALIDATION_ERROR', params: { issues: zodIssues(parsed.error) } } });
      return;
    }
    const { entry, strategy, providerIds, faultInjection } = parsed.data;
    const active = resolveActiveProviders(runtime, providerIds);
    if (!active.ok) {
      res.status(400).json({ ok: false, error: { code: active.code, ...(active.params ? { params: active.params } : {}) } });
      return;
    }
    if (faultInjection) {
      const unknown = Object.keys(faultInjection).filter((id) => !runtime.hasProvider(id));
      if (unknown.length > 0) {
        res.status(400).json({ ok: false, error: { code: 'UNKNOWN_PROVIDER', params: { providers: unknown } } });
        return;
      }
    }
    const savedFaults = runtime.getFaults();
    try {
      if (faultInjection) runtime.setFaults(faultInjection);
      const { record } = await verifyEntryWith(entry, (q) => runtime.query(q), {
        activeProviderIds: active.ids,
        forceTitleSearch: strategy === 'title',
      });
      res.json({ ok: true, data: record });
    } catch (err) {
      next(err);
    } finally {
      runtime.setFaults(savedFaults);
    }
  });

  return router;
}
