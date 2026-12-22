import type { MetadataProvider } from './types';

export class MetadataProviderRegistry {
  private providers = new Map<string, MetadataProvider>();

  register(provider: MetadataProvider): this {
    this.providers.set(provider.id, provider);
    return this;
  }

  has(id: string): boolean {
    return this.providers.has(id);
  }

  get(id: string): MetadataProvider | undefined {
    return this.providers.get(id);
  }

  list(): MetadataProvider[] {
    return Array.from(this.providers.values());
  }

  ids(): string[] {
    return Array.from(this.providers.keys());
  }
}
