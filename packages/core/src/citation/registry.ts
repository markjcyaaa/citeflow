import type { DocumentSegment } from '../types/domain';
import type { CitationStylePlugin } from './types';
import { numericStyle } from './numeric';
import { authorYearStyle } from './authorYear';

export class CitationStyleRegistry {
  private styles = new Map<string, CitationStylePlugin>();

  register(plugin: CitationStylePlugin): this {
    this.styles.set(plugin.id, plugin);
    return this;
  }

  get(id: string): CitationStylePlugin | undefined {
    return this.styles.get(id);
  }

  list(): CitationStylePlugin[] {
    return Array.from(this.styles.values());
  }

  detect(bodySegments: DocumentSegment[]): { styleId: string; confidence: number; scores: Record<string, number> } {
    const scores: Record<string, number> = {};
    let bestId = '';
    let best = -1;
    for (const plugin of this.styles.values()) {
      let c = 0;
      try {
        c = plugin.detectConfidence(bodySegments);
      } catch {
        c = 0;
      }
      if (!Number.isFinite(c)) c = 0;
      scores[plugin.id] = c;
      if (c > best) {
        best = c;
        bestId = plugin.id;
      }
    }
    if (best <= 0 || !bestId) {
      return { styleId: 'numeric', confidence: 0, scores };
    }
    return { styleId: bestId, confidence: best, scores };
  }
}

export function createDefaultCitationRegistry(): CitationStyleRegistry {
  return new CitationStyleRegistry().register(numericStyle).register(authorYearStyle);
}

export const defaultCitationStyleRegistry = createDefaultCitationRegistry();
