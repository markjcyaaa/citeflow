import { Router } from 'express';
import type { Request, Response } from 'express';
import { FaultToggleRequestSchema } from '@citeflow/core';
import { ProviderRegistryError } from '../runtime';
import type { ProviderRuntime } from '../runtime';

export function createDebugRouter(runtime: ProviderRuntime): Router {
  const router = Router();

  router.get('/debug/fault', (_req: Request, res: Response) => {
    if (!runtime.config.enableFaultSim) {
      res.status(403).json({ ok: false, error: { code: 'FAULT_SIM_DISABLED' } });
      return;
    }
    res.json({ ok: true, data: { faults: runtime.getFaults() } });
  });

  router.post('/debug/fault', (req: Request, res: Response) => {
    if (!runtime.config.enableFaultSim) {
      res.status(403).json({
        ok: false,
        error: { code: 'FAULT_SIM_DISABLED', params: { envVar: 'ENABLE_FAULT_SIM' } },
      });
      return;
    }
    const parsed = FaultToggleRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: {
          code: 'VALIDATION_ERROR',
          params: { issues: parsed.error.issues.map((i) => (i.path.length ? i.path.join('.') + ':' : '') + i.code).join('; ') },
        },
      });
      return;
    }
    try {
      if (parsed.data.faults) runtime.setFaults(parsed.data.faults);
      if (parsed.data.providerId && parsed.data.fault) runtime.setFault(parsed.data.providerId, parsed.data.fault);
      res.json({ ok: true, data: { faults: runtime.getFaults() } });
    } catch (err) {
      if (err instanceof ProviderRegistryError) {
        res.status(400).json({ ok: false, error: { code: err.code, params: err.params } });
        return;
      }
      res.status(400).json({ ok: false, error: { code: 'VALIDATION_ERROR' } });
    }
  });

  return router;
}
