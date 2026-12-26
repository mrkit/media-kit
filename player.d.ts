// Types for player.js, for TypeScript apps. The contract is in README.md.
export type Source = { kind?: string; url: string; seekable?: boolean };
export type Marker = { at: number; end?: number; kind?: string; id?: unknown; snap?: boolean };
export type Described = {
  id?: unknown; title?: string; subtitle?: string;
  src?: string; sources?: Source[]; poster?: string;
  duration?: number; fps?: number; width?: number; height?: number;
  start?: number; end?: number | null;
  markers?: Marker[]; snaps?: number[]; cues?: string; sprite?: string;
};
export type Loop = { in: number; out: number | null; id: unknown; done: number; dirty?: boolean; speed?: number };
export type List<E> = E[] | { entries: E[]; more?: () => Promise<unknown>; done?: boolean; loading?: boolean; listeners?: Set<() => void>; label?: string };
export type Hooks<E> = Partial<{
  current(entry: E | null, p: Player<E>): void;
  tick(entry: E, t: number, p: Player<E>): void;
  seek(entry: E, t: number, p: Player<E>): void;
  pause(entry: E, p: Player<E>): void;
  leaveItem(entry: E, t: number, p: Player<E>, info?: { unload: boolean }): void;
  ended(entry: E, p: Player<E>): boolean | void;
  rate(entry: E, n: number, p: Player<E>): void;
  hold(entry: E, p: Player<E>): void;
  saveLoop(entry: E, loop: { in: number; out: number; id: unknown; speed: number; remove: boolean }, p: Player<E>): Promise<{ id: unknown } | void>;
  slow(entry: E, kind: string, p: Player<E>): boolean | void;
  failed(entry: E, p: Player<E>): [string, () => void] | void;
  key(e: KeyboardEvent, p: Player<E>): boolean | void;
  decorate(slot: HTMLElement, entry: E): void;
  turned(entry: E): number;
  /** [ or ]: turn and save; resolve to the new degrees. Without turned, the player keeps turns itself. */
  turn(entry: E, dir: -1 | 1, p: Player<E>): number | void | Promise<number | void>;
  arrange(list: List<E>, from: number, p: Player<E>): void;
  leave(why: "button" | "escape" | "swipe" | "empty"): void;
  source(entry: E, p: Player<E>): void;
  loop(entry: E, loop: Loop | null, p: Player<E>): void;
  paint(entry: E, p: Player<E>): void;
  muted(m: boolean): void;
}>;
export type Options<E> = {
  queue?: boolean; describe?: (entry: E) => Described; hooks?: Hooks<E>;
  settings?: { get(key: string): unknown; set(key: string, value: unknown): void }; storageKey?: string;
  toast?: (text: string, action?: string, onAction?: () => void, ms?: number) => void;
  sheet?: (title: string, build: (body: HTMLElement, close: () => void) => void, o?: { onclose?: () => void }) => { close(): void };
  keys?: [string, string][]; hideKeys?: string[]; skipKeys?: string[];
  mediaTitle?: string; appFullscreen?: { toggle(): void; active(): boolean }; active?: () => boolean;
  muted?: boolean; autoplay?: boolean; closeButton?: boolean; closeIcon?: string; closeLabel?: string;
  speeds?: number[]; skip?: number; skipJL?: number; smoothFps?: number; volumeGesture?: boolean; pip?: boolean; airplay?: boolean;
  text?: Partial<Record<"failed" | "buffering" | "loading" | "failedToast" | "empty" | "emptyAction" | "unreachable" | "saveFailed", string>>;
};
export interface Player<E = Described> {
  el: HTMLElement;
  open(list: List<E>, index?: number, o?: { start?: boolean; autoplay?: boolean }): Promise<void>;
  jump(i: number, o?: { autoplay?: boolean }): void;
  go(dir: number, velocity?: number, animate?: boolean): boolean;
  play(): Promise<void>; pause(): void; toggle(): void; seek(t: number): void; skip(dir: number, by?: number): void;
  frameStep(dir: number): void; show(on?: boolean): void; keysSheet(): void; fullscreen(): void;
  toast: NonNullable<Options<E>["toast"]>; sheet: NonNullable<Options<E>["sheet"]>;
  setMuted(m: boolean, quiet?: boolean, showHud?: boolean): void; setVolume(v: number): void;
  setSpeed(s: number): void; stepSpeed(dir: number): void; setPoint(which: "in" | "out"): void; clearLoop(): void;
  loopStretch(l: { in: number; out: number; id?: unknown; speed?: number }): void; saveLoop(): Promise<void>;
  setSources(list: Source[]): void; hold(on: boolean): void; refresh(): void; redecorate(): void; turn(dir: -1 | 1): Promise<void>; listChanged(): void;
  settingChanged(key: string): void; configure(conf: { muted?: boolean }): void;
  setVisible(v: boolean, o?: { release?: boolean }): void; unload(): void; destroy(): void;
  addControls(where: "top" | "bottom", ...els: Node[]): void;
  readonly list: List<E> | null; readonly index: number; readonly entry: E | null; readonly video: HTMLVideoElement;
  readonly slot: HTMLElement; readonly kind: string; readonly seekable: boolean; readonly time: number; readonly duration: number;
  readonly speed: number; readonly loop: Loop | null; readonly muted: boolean; readonly modal: boolean; readonly visible: boolean;
  readonly scrubbing: boolean; readonly speeds: number[];
}
export function createPlayer<E = Described>(root: HTMLElement, options?: Options<E>): Player<E>;
export const PLAYER_KEYS: [string, string][];
export const SPEEDS: number[];
export const SPEED_LABEL: Record<number, string>;
export function clock(seconds: number): string;
export function h(spec: string, props?: unknown, ...kids: unknown[]): HTMLElement;
export function icon(name: string | { d: string; fill?: boolean }, size?: number): SVGElement;
export function iconButton(name: string, label: string, onclick: () => void, extra?: string): HTMLButtonElement;

/** The player's waiting sign for a plain <video> of the host's. */
export function waitSign(video: HTMLVideoElement, text?: { loading?: string; buffering?: string }): { el: HTMLElement; stop(): void };
