// Types for photo.js. The contract is in README.md.
export const PHOTO_KEYS: [string, string][];
export const GRID_KEYS: [string, string][];
export type PhotoView = {
  root: HTMLElement; img: HTMLImageElement;
  show(src: string, o?: { alt?: string; fullSrc?: string }): void;
  clear(): void; fit(): void; full(at?: { x: number; y: number }): void; toggle(at?: { x: number; y: number }): void;
  readonly zoomed: boolean; readonly src: string | null; destroy(): void;
};
export function createPhotoView(root: HTMLElement, opts?: {
  active?: () => boolean; keys?: string[]; clickToZoom?: boolean; onChange?: (zoomed: boolean) => void;
}): PhotoView;
export function gridKeys(container: HTMLElement, opts?: {
  item?: string; active?: () => boolean; more?: () => void; open?: (el: HTMLElement) => void;
}): { mark(el: HTMLElement, o?: { scroll?: boolean }): void; readonly current: HTMLElement | null; destroy(): void };
