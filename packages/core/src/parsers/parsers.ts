import type { DocumentModel, InputMode } from '../types/domain';
import { segmentDocument, type SegmentOptions } from '../segmenter/segmenter';

export interface DocumentParserInput {
  buffer?: ArrayBuffer;
  text?: string;
  fileName: string;
  mimeType?: string;
  mode?: InputMode;
  referencesStartIndex?: number;
}

export interface DocumentParser {
  id: string;
  supportedExtensions: string[];
  parse(input: DocumentParserInput): Promise<DocumentModel>;
}

export type LimitErrorCode = 'FILE_TOO_LARGE' | 'TOO_MANY_ENTRIES' | 'UNSUPPORTED_FILE_TYPE';

export class CiteFlowLimitError extends Error {
  code: LimitErrorCode;
  constructor(code: LimitErrorCode, message: string) {
    super(message);
    this.name = 'CiteFlowLimitError';
    this.code = code;
  }
}

export interface ParserLimits {
  maxFileSizeBytes: number;
  maxBatchEntries: number;
}

export const DEFAULT_PARSER_LIMITS: ParserLimits = {
  maxFileSizeBytes: 5 * 1024 * 1024,
  maxBatchEntries: 30,
};

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export function buildDocumentFromText(
  rawText: string,
  sourceName: string,
  mimeType: string,
  options: SegmentOptions = {},
): DocumentModel {
  const text = normalizeNewlines(rawText);
  const { segments, inputMode } = segmentDocument(text, options);
  return {
    id: 'doc_' + fnv1a(sourceName + ':' + text.length + ':' + text.slice(0, 96)),
    sourceName,
    mimeType,
    inputMode,
    segments,
    rawText: text,
  };
}

export function toArrayBuffer(buffer: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (buffer instanceof ArrayBuffer) return buffer;
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

/** Direct text paste parser. */
export class RawTextParser implements DocumentParser {
  id = 'raw-text';
  supportedExtensions: string[] = [];
  async parse(input: DocumentParserInput): Promise<DocumentModel> {
    const text = normalizeNewlines(input.text ?? '');
    return buildDocumentFromText(text, input.fileName || 'pasted-text', input.mimeType || 'text/plain', {
      mode: input.mode,
      referencesStartIndex: input.referencesStartIndex,
    });
  }
}

/** UTF-8 plain text parser. */
export class TxtParser implements DocumentParser {
  id = 'txt';
  supportedExtensions: string[] = ['txt'];
  async parse(input: DocumentParserInput): Promise<DocumentModel> {
    let text = input.text;
    if (text == null) {
      if (!input.buffer) throw new Error('TXT_INPUT_REQUIRED');
      text = new TextDecoder('utf-8').decode(new Uint8Array(input.buffer));
    }
    const normalized = normalizeNewlines(text);
    return buildDocumentFromText(normalized, input.fileName, input.mimeType || 'text/plain', {
      mode: input.mode,
      referencesStartIndex: input.referencesStartIndex,
    });
  }
}

/**
 * DOCX parser backed by mammoth (works in browser and Node).
 * Paragraph index and exact character offsets are preserved by the segmenter.
 */
export class DocxParser implements DocumentParser {
  id = 'docx';
  supportedExtensions: string[] = ['docx'];
  async parse(input: DocumentParserInput): Promise<DocumentModel> {
    let text = input.text;
    if (text == null) {
      if (!input.buffer) throw new Error('DOCX_BUFFER_REQUIRED');
      const mod: { default?: { extractRawText: (o: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> }; extractRawText?: (o: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }> } = await import('mammoth');
      const mammoth = mod.default ?? mod;
      if (!mammoth || typeof mammoth.extractRawText !== 'function') {
        throw new Error('DOCX_PARSER_LOAD_FAILED');
      }
      const ab = toArrayBuffer(input.buffer);
      // mammoth's Node build expects { buffer }, while the browser build expects { arrayBuffer }.
      const NodeBuffer = (globalThis as { Buffer?: { from: (b: ArrayBuffer) => unknown } }).Buffer;
      const opts: { arrayBuffer: ArrayBuffer; buffer?: unknown } = { arrayBuffer: ab };
      if (NodeBuffer) opts.buffer = NodeBuffer.from(ab);
      const result = await mammoth.extractRawText(opts as { arrayBuffer: ArrayBuffer });
      text = result.value;
    }
    const normalized = normalizeNewlines(text);
    return buildDocumentFromText(normalized, input.fileName, input.mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', {
      mode: input.mode,
      referencesStartIndex: input.referencesStartIndex,
    });
  }
}

export class ParserRegistry {
  limits: ParserLimits;
  private parsers = new Map<string, DocumentParser>();

  constructor(limits: ParserLimits = { ...DEFAULT_PARSER_LIMITS }) {
    this.limits = limits;
  }

  register(parser: DocumentParser): this {
    this.parsers.set(parser.id, parser);
    return this;
  }

  list(): DocumentParser[] {
    return Array.from(this.parsers.values());
  }

  resolve(fileName: string, mimeType?: string): DocumentParser | undefined {
    const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
    for (const p of this.parsers.values()) {
      if (p.supportedExtensions.some((e) => e.replace(/^\./, '').toLowerCase() === ext)) return p;
    }
    if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
      return this.parsers.get('docx');
    }
    if (mimeType && mimeType.startsWith('text/plain')) return this.parsers.get('txt');
    return undefined;
  }

  async parse(input: DocumentParserInput): Promise<DocumentModel> {
    if (input.buffer && input.buffer.byteLength > this.limits.maxFileSizeBytes) {
      throw new CiteFlowLimitError(
        'FILE_TOO_LARGE',
        'File exceeds the maximum allowed size of ' + this.limits.maxFileSizeBytes + ' bytes.',
      );
    }
    let parser = this.resolve(input.fileName, input.mimeType);
    if (!parser && input.text != null) parser = this.parsers.get('raw-text');
    if (!parser) {
      throw new CiteFlowLimitError('UNSUPPORTED_FILE_TYPE', 'Unsupported file type: ' + input.fileName);
    }
    return parser.parse(input);
  }

  assertBatchSize(count: number): void {
    if (count > this.limits.maxBatchEntries) {
      throw new CiteFlowLimitError(
        'TOO_MANY_ENTRIES',
        'Too many entries: ' + count + ' (maximum is ' + this.limits.maxBatchEntries + ').',
      );
    }
  }
}

export function createDefaultParserRegistry(limits?: Partial<ParserLimits>): ParserRegistry {
  const merged: ParserLimits = { ...DEFAULT_PARSER_LIMITS, ...(limits ?? {}) };
  return new ParserRegistry(merged)
    .register(new TxtParser())
    .register(new DocxParser())
    .register(new RawTextParser());
}
