import express from 'express';
import cors from 'cors';
import { loadConfig, type ServerConfig } from './config';
import { createLogger, type Logger } from './logger';
import { createRuntime, type ProviderRuntime } from './runtime';
import type { MetadataProvider } from './providers/types';
import { createHealthRouter } from './routes/health';
import { createVerifyRouter } from './routes/verify';
import { createDebugRouter } from './routes/debug';

export interface CreateServerAppDeps {
  logger?: Logger;
  runtime?: ProviderRuntime;
  providers?: MetadataProvider[];
}

export interface ServerApp {
  app: express.Express;
  runtime: ProviderRuntime;
  config: ServerConfig;
}

export function createServerApp(configOverride: Partial<ServerConfig> = {}, deps: CreateServerAppDeps = {}): ServerApp {
  const config = loadConfig(configOverride);
  const logger = deps.logger ?? createLogger({ secrets: [config.openalexApiKey], level: config.nodeEnv === 'test' ? 'silent' : 'info' });
  const runtime = deps.runtime ?? createRuntime(config, { logger, providers: deps.providers });

  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: true }));
  app.use(express.json({ limit: '2mb' }));

  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      logger.info('http', { method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - started });
    });
    next();
  });

  app.use('/api/v1', createHealthRouter(runtime));
  app.use('/api/v1', createVerifyRouter(runtime));
  app.use('/api/v1', createDebugRouter(runtime));

  app.use((_req, res) => {
    res.status(404).json({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    logger.error('unhandled error', { message: err instanceof Error ? err.message : String(err) });
    if (res.headersSent) return;
    res.status(500).json({ ok: false, error: { code: 'INTERNAL_ERROR' } });
  });

  return { app, runtime, config };
}
