import type { BibEntry, CitationLink, DocumentSegment, InTextCitation } from '../types/domain';

export interface CitationStylePlugin {
  id: string;
  displayName: string;
  /** Confidence in [0, 1] that this style governs the given body segments. */
  detectConfidence(bodySegments: DocumentSegment[]): number;
  extractInText(bodySegments: DocumentSegment[]): InTextCitation[];
  link(inText: InTextCitation[], bibs: BibEntry[]): CitationLink[];
}
