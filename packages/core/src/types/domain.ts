/**
 * CiteFlow core domain types.
 * Every entity is JSON-serializable. Provider results always live in a
 * Record<ProviderId, ProviderResponse> map - there is no hardcoded 2-provider limit.
 *
 * All user-facing status/reason semantics are expressed as machine-readable
 * enum codes plus optional structured params. Natural-language rendering is
 * owned exclusively by the UI layer (apps/web/src/i18n).
 */

export type InputMode = 'full_paper' | 'bib_only' | 'body_only' | 'single_query';

export type SegmentZone = 'body' | 'references' | 'front_matter' | 'appendix';

/** JSON-serializable placeholder values for structured code params. */
export type ParamValue = string | number | boolean | Array<string | number>;
export type StructuredParams = Record<string, ParamValue>;

export interface DocumentSegment {
  id: string;
  index: number;
  zone: SegmentZone;
  text: string;
  charStart: number;
  charEnd: number;
  meta?: Record<string, unknown>;
}

export interface DocumentModel {
  id: string;
  sourceName: string;
  mimeType: string;
  inputMode: InputMode;
  segments: DocumentSegment[];
  rawText: string;
}

export type NumericRangeErrorCode = 'inverted_range' | 'oversized_range' | 'malformed_range';

export interface InTextCitationParsed {
  numbers?: number[];
  authorSurname?: string;
  year?: string;
  suffix?: string;
  invalidReasonCode?: NumericRangeErrorCode;
}

export interface InTextCitation {
  id: string;
  style: string;
  rawText: string;
  segmentId: string;
  charStart: number;
  charEnd: number;
  parsed: InTextCitationParsed;
}

export interface ParsedBibFields {
  doi?: string;
  title?: string;
  authors?: string[];
  year?: number;
  venue?: string;
}

export interface BibEntry {
  id: string;
  rawText: string;
  explicitIndex?: number;
  segmentId?: string;
  fields: ParsedBibFields;
  dedupeKey: string;
}

export type LinkStatus =
  | 'linked'
  | 'missing_bib'
  | 'ambiguous'
  | 'uncited'
  | 'invalid_ref'
  | 'not_applicable';

export type LinkNoteCode =
  | NumericRangeErrorCode
  | 'missing_index'
  | 'duplicate_explicit_index'
  | 'no_matching_reference'
  | 'multiple_matches_same_suffix'
  | 'multiple_matches_no_suffix';

export interface CitationLink {
  id: string;
  inTextId?: string;
  bibEntryIds: string[];
  status: LinkStatus;
  /** Machine-readable detail code for the link status. */
  noteCode?: LinkNoteCode;
  /** Structured interpolation params for noteCode. */
  noteParams?: StructuredParams;
}

export interface NormalizedWork {
  providerId: string;
  externalId: string;
  url?: string;
  doi?: string;
  title?: string;
  authors: string[];
  year?: number;
  onlineYear?: number;
  printYear?: number;
  venue?: string;
  raw?: unknown;
}

export type ProviderStatus =
  | 'ok'
  | 'not_found'
  | 'rate_limited'
  | 'timeout'
  | 'circuit_open'
  | 'error';

export interface ProviderResponse {
  providerId: string;
  ok: boolean;
  status: ProviderStatus;
  latencyMs: number;
  fetchedAt: string;
  candidates: NormalizedWork[];
  errorCode?: string;
  errorParams?: StructuredParams;
  fromCache?: boolean;
}

export type VerdictLevel = 'verified' | 'minor_diff' | 'conflict' | 'unmatched' | 'error';

export type DiffField = 'doi' | 'title' | 'authors' | 'year' | 'venue';

export type DiffReasonCode =
  | 'doi_mismatch'
  | 'missing_doi'
  | 'provider_missing_doi'
  | 'missing_title'
  | 'provider_missing_title'
  | 'casing_or_punctuation'
  | 'title_minor_diff'
  | 'title_mismatch'
  | 'missing_authors'
  | 'provider_missing_authors'
  | 'author_mismatch'
  | 'author_format_diff'
  | 'missing_year'
  | 'provider_missing_year'
  | 'online_print_year_diff'
  | 'year_off_by_one'
  | 'year_mismatch'
  | 'missing_venue'
  | 'provider_missing_venue'
  | 'venue_casing_or_punctuation'
  | 'venue_variant'
  | 'venue_mismatch';

export interface FieldDiff {
  field: DiffField;
  userValue?: string;
  providerValues: Record<string, string | undefined>;
  severity: 'match' | 'minor' | 'major';
  reasonCode?: DiffReasonCode;
  reasonParams?: StructuredParams;
}

export type UserAction = 'pending' | 'accepted_suggestion' | 'kept_original' | 'deferred';

export type RecordNoteCode =
  | 'no_active_providers'
  | 'insufficient_fields'
  | 'no_candidates'
  | 'provider_failure'
  | 'provider_disagreement'
  | 'major_diff'
  | 'competing_candidate'
  | 'single_source_verification'
  | 'title_similarity_below_threshold'
  | 'author_unconfirmed'
  | 'year_unconfirmed'
  | 'doi_unconfirmed';

export interface VerificationRecord {
  bibEntryId: string;
  providerResults: Record<string, ProviderResponse>;
  diffs: FieldDiff[];
  verdict: VerdictLevel;
  suggestedFields?: ParsedBibFields;
  userAction: UserAction;
  userNote?: string;
  /** Machine-readable note code, e.g. insufficient_fields or provider_failure. */
  noteCode?: RecordNoteCode;
  /** Structured interpolation params for noteCode. */
  noteParams?: StructuredParams;
}

export type FaultType = 'none' | 'timeout' | 'rate_limit_429' | 'server_500' | 'schema_drift';

export type FaultConfig = Record<string, FaultType>;

export interface ProviderStats {
  requests: number;
  success: number;
  notFound: number;
  errors: number;
  totalLatencyMs: number;
  avgLatencyMs: number;
  lastLatencyMs: number;
  lastError?: string;
  lastErrorAt?: string;
}

export type CircuitState = 'closed' | 'open' | 'half_open';

export type HealthErrorCode = 'fault_simulation_active' | 'circuit_breaker_open' | 'health_check_failed' | 'health_check_error';

export interface ProviderHealthSnapshot {
  providerId: string;
  ok: boolean;
  latencyMs: number;
  quotaRemaining?: number | null;
  circuitState: CircuitState;
  consecutiveFailures: number;
  /** Machine-readable health problem code. */
  healthErrorCode?: HealthErrorCode;
  /** Structured interpolation params for healthErrorCode. */
  healthErrorParams?: StructuredParams;
  stats: ProviderStats;
  simulatedFault?: FaultType;
  checkedAt: string;
}
