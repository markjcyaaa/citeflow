import { z } from 'zod';

/** Zod schemas used at every system boundary (server routes, transports). */

export const SegmentZoneSchema = z.enum(['body', 'references', 'front_matter', 'appendix']);

export const DocumentSegmentSchema = z.object({
  id: z.string(),
  index: z.number().int(),
  zone: SegmentZoneSchema,
  text: z.string(),
  charStart: z.number().int(),
  charEnd: z.number().int(),
  meta: z.record(z.unknown()).optional(),
});

export const DocumentModelSchema = z.object({
  id: z.string(),
  sourceName: z.string(),
  mimeType: z.string(),
  inputMode: z.enum(['full_paper', 'bib_only', 'body_only', 'single_query']),
  segments: z.array(DocumentSegmentSchema),
  rawText: z.string(),
});

export const ParsedBibFieldsSchema = z.object({
  doi: z.string().optional(),
  title: z.string().optional(),
  authors: z.array(z.string()).optional(),
  year: z.number().optional(),
  venue: z.string().optional(),
});

export const BibEntrySchema = z.object({
  id: z.string(),
  rawText: z.string(),
  explicitIndex: z.number().int().optional(),
  segmentId: z.string().optional(),
  fields: ParsedBibFieldsSchema,
  dedupeKey: z.string(),
});

export const FaultTypeSchema = z.enum(['none', 'timeout', 'rate_limit_429', 'server_500', 'schema_drift']);

export const FaultConfigSchema = z.record(FaultTypeSchema);

export const NormalizedWorkSchema = z.object({
  providerId: z.string(),
  externalId: z.string(),
  url: z.string().optional(),
  doi: z.string().optional(),
  title: z.string().optional(),
  authors: z.array(z.string()),
  year: z.number().optional(),
  onlineYear: z.number().optional(),
  printYear: z.number().optional(),
  venue: z.string().optional(),
  raw: z.unknown().optional(),
});

export const ParamValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.union([z.string(), z.number()])),
]);

export const StructuredParamsSchema = z.record(ParamValueSchema);

export const ProviderResponseSchema = z.object({
  providerId: z.string(),
  ok: z.boolean(),
  status: z.enum(['ok', 'not_found', 'rate_limited', 'timeout', 'circuit_open', 'error']),
  latencyMs: z.number(),
  fetchedAt: z.string(),
  candidates: z.array(NormalizedWorkSchema),
  errorCode: z.string().optional(),
  errorParams: StructuredParamsSchema.optional(),
  fromCache: z.boolean().optional(),
});

export const FieldDiffSchema = z.object({
  field: z.enum(['doi', 'title', 'authors', 'year', 'venue']),
  userValue: z.string().optional(),
  providerValues: z.record(z.string().optional()),
  severity: z.enum(['match', 'minor', 'major']),
  reasonCode: z.string().optional(),
  reasonParams: StructuredParamsSchema.optional(),
});

export const VerificationRecordSchema = z.object({
  bibEntryId: z.string(),
  providerResults: z.record(ProviderResponseSchema),
  diffs: z.array(FieldDiffSchema),
  verdict: z.enum(['verified', 'minor_diff', 'conflict', 'unmatched', 'error']),
  suggestedFields: ParsedBibFieldsSchema.optional(),
  userAction: z.enum(['pending', 'accepted_suggestion', 'kept_original', 'deferred']),
  userNote: z.string().optional(),
  noteCode: z.string().optional(),
  noteParams: StructuredParamsSchema.optional(),
});

export const VerifyBatchRequestSchema = z.object({
  taskId: z.string().min(1),
  entries: z.array(BibEntrySchema),
  providerIds: z.array(z.string()).optional(),
  faultInjection: FaultConfigSchema.optional(),
});

export const VerifySingleRequestSchema = z.object({
  entry: BibEntrySchema,
  strategy: z.enum(['auto', 'title']).optional(),
  providerIds: z.array(z.string()).optional(),
  faultInjection: FaultConfigSchema.optional(),
});

export const FaultToggleRequestSchema = z
  .object({
    providerId: z.string().optional(),
    fault: FaultTypeSchema.optional(),
    faults: FaultConfigSchema.optional(),
  })
  .refine((v) => v.faults !== undefined || (v.providerId !== undefined && v.fault !== undefined), {
    message: 'invalid_fault_request',
  });
