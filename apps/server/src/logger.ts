export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface Logger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/** Redact secrets and api_key query values from any log string. */
export function redactSecrets(input: string, secrets: Array<string | undefined> = []): string {
  let out = input;
  for (const s of secrets) {
    if (s && s.length > 0) out = out.split(s).join('***');
  }
  out = out.replace(/(api_key=)[^&\s"']+/gi, '$1***');
  return out;
}

/** Remove sensitive query parameters from a URL string before logging. */
export function sanitizeUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.searchParams.has('api_key')) u.searchParams.set('api_key', '***');
    return u.toString();
  } catch {
    return redactSecrets(url);
  }
}

export function createLogger(opts: { level?: LogLevel; secrets?: Array<string | undefined>; sink?: (line: string) => void } = {}): Logger {
  const level = opts.level ?? 'info';
  const secrets = opts.secrets ?? [];
  const rank: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };
  const sink = opts.sink ?? ((line: string) => console.log(line));
  const emit = (lvl: LogLevel, message: string, meta?: Record<string, unknown>): void => {
    if (rank[lvl] < rank[level]) return;
    let metaText = '';
    if (meta && Object.keys(meta).length > 0) {
      try {
        metaText = ' ' + redactSecrets(JSON.stringify(meta), secrets);
      } catch {
        metaText = '';
      }
    }
    sink(redactSecrets(new Date().toISOString() + ' [' + lvl.toUpperCase() + '] ' + message + metaText, secrets));
  };
  return {
    debug: (m, meta) => emit('debug', m, meta),
    info: (m, meta) => emit('info', m, meta),
    warn: (m, meta) => emit('warn', m, meta),
    error: (m, meta) => emit('error', m, meta),
  };
}

export const silentLogger: Logger = createLogger({ level: 'silent' });
