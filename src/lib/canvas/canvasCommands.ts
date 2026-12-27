import type { ComponentType } from 'react';

/**
 * Canvas-scoped command palette actions (whiteboard S7). The command palette lives outside the
 * canvas page, so CanvasPage registers its actions here while mounted and the palette merges
 * them into its `/` command list (searchable as e.g. `/zoom fit`, `/find`, `/page`).
 */
export interface CanvasCommand {
  key: string;
  label: string;
  shortcut?: string;
  Icon?: ComponentType<{ className?: string }>;
  run: () => void;
}

let current: CanvasCommand[] = [];

export function setCanvasCommands(cmds: CanvasCommand[]): void {
  current = cmds;
}

export function clearCanvasCommands(): void {
  current = [];
}

export function getCanvasCommands(): CanvasCommand[] {
  return current;
}
