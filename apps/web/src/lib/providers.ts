export function providerDisplayName(id: string): string {
  if (id === 'crossref') return 'Crossref';
  if (id === 'openalex') return 'OpenAlex';
  if (id === 'mock') return 'Mock';
  if (!id) return id;
  return id.charAt(0).toUpperCase() + id.slice(1);
}
