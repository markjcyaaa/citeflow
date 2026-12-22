/** Structured, language-neutral UI message references. */

export type ParamValue = string | number | boolean | Array<string | number>;
export type I18nParams = Record<string, ParamValue>;

export interface MessageRef {
  key: string;
  params?: I18nParams;
}

/** Error carrying an i18n key + params instead of a finished sentence. */
export class CodedError extends Error {
  readonly key: string;
  readonly params?: I18nParams;

  constructor(key: string, params?: I18nParams) {
    super(key);
    this.name = 'CodedError';
    this.key = key;
    this.params = params;
  }
}

export function toMessageRef(err: unknown): MessageRef {
  if (err instanceof CodedError) return { key: err.key, params: err.params };
  return { key: 'errors.unexpected' };
}
