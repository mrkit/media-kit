// Types for slideshow.js. The contract is in README.md.
import type { Described, Player } from "./player.js";
export type ShowItem = { kind: "photo" | "video"; [k: string]: unknown };
export function playShow<I extends ShowItem>(items: I[], opts?: {
  title?: string; photoSeconds?: number; fadeMs?: number; start?: number; music?: string; musicVolume?: number;
  describe?: (item: I) => Described; photoUrl?: (item: I) => string; onClose?: (index: number) => void;
  toast?: (text: string) => void;
}): { close(): void; step(d: number): void; toggle(): void; readonly index: number; readonly paused: boolean; player: Player<I> };
