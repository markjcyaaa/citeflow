import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
let envLoaded = false;

function ensureEnvLoaded(): void {
  if (envLoaded) return;
  envLoaded = true;
  dotenv.config({ path: path.resolve(here, '../.env') });
}

export interface ServerConfig {
  nodeEnv: string;
  host: string;
  port: number;
  openalexApiKey?: string;
  crossrefMailto?: string;
  enableFaultSim: boolean;
  requestTimeoutMs: number;
  retry: { maxRetries: number; baseDelayMs: number };
  rateLimit: { requestsPerSecond: number; concurrency: number };
  circuit: { failureThreshold: number; openDurationMs: number };
  cacheTtlMs: number;
  maxBatchEntries: number;
  maxFileSizeBytes: number;
  defaultProviderIds: string[];
  openalexBaseUrl: string;
  crossrefBaseUrl: string;
}

export function loadConfig(overrides: Partial<ServerConfig> = {}, env: NodeJS.ProcessEnv = process.env): ServerConfig {
  ensureEnvLoaded();
  const get = (k: string): string | undefined => env[k];
  const nodeEnv = get('NODE_ENV') ?? 'development';
  const base: ServerConfig = {
    nodeEnv,
    host: get('HOST') ?? '127.0.0.1',
    port: Number(get('PORT') ?? 18787),
    openalexApiKey: get('OPENALEX_API_KEY') || undefined,
    crossrefMailto: get('CROSSREF_MAILTO') || undefined,
    enableFaultSim: nodeEnv !== 'production' || get('ENABLE_FAULT_SIM') === 'true',
    requestTimeoutMs: Number(get('PROVIDER_TIMEOUT_MS') ?? 6000),
    retry: { maxRetries: 2, baseDelayMs: 1000 },
    rateLimit: { requestsPerSecond: Number(get('PROVIDER_RATE_LIMIT_RPS') ?? 1), concurrency: 1 },
    circuit: { failureThreshold: 5, openDurationMs: 60000 },
    cacheTtlMs: Number(get('PROVIDER_CACHE_TTL_MS') ?? 600000),
    maxBatchEntries: Number(get('MAX_BATCH_ENTRIES') ?? 30),
    maxFileSizeBytes: Number(get('MAX_FILE_SIZE_BYTES') ?? 5 * 1024 * 1024),
    defaultProviderIds: (get('PROVIDERS') ?? 'crossref,openalex').split(',').map((s) => s.trim()).filter(Boolean),
    openalexBaseUrl: 'https://api.openalex.org',
    crossrefBaseUrl: 'https://api.crossref.org',
  };
  return {
    ...base,
    ...overrides,
    retry: { ...base.retry, ...(overrides.retry ?? {}) },
    rateLimit: { ...base.rateLimit, ...(overrides.rateLimit ?? {}) },
    circuit: { ...base.circuit, ...(overrides.circuit ?? {}) },
  };
}
