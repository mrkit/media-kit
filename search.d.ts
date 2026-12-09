// Types for search.js. The contract is in README.md.
export const SEARCH_KEYS: [string, string][];
export type SearchResult = { count?: number; note?: string } | void;
export function searchNote(q: string, result: SearchResult): string;
export type SearchBox = {
  root: HTMLElement; input: HTMLInputElement;
  search(q: string): Promise<void>; clear(): void; note(text: string): void; focus(): void;
  readonly value: string; destroy(): void;
};
export function createSearch(root: HTMLElement, opts?: {
  run?: (q: string, o: { signal: AbortSignal }) => Promise<SearchResult>;
  clear?: () => void;
  placeholder?: string; label?: string; button?: string; value?: string;
  active?: () => boolean; slash?: boolean;
}): SearchBox;
