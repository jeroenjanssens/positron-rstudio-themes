/**
 * Index of the next (1) or previous (-1) item, wrapping around. If the current
 * item isn't in the list (-1), start at the first (next) or the last (previous).
 */
export function stepIndex(current: number, length: number, direction: 1 | -1): number {
  if (current === -1) return direction === 1 ? 0 : length - 1;
  return (current + direction + length) % length;
}
