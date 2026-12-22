import { Router } from 'express';
import type { Request, Response, NextFunction } from 'express';
import type { ProviderRuntime } from '../runtime';

export function createHealthRouter(runtime: ProviderRuntime): Router {
  const router = Router();

  router.get('/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const providers = await runtime.health();
      const list = Object.values(providers);
      const status = list.some((p) => p.ok) ? 'ok' : 'degraded';
      res.json({
        ok: true,
        data: {
          status,
          providers,
          faults: runtime.getFaults(),
          timestamp: new Date().toISOString(),
        },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
