/** Local ids for list rows inside a character sheet (no crypto needed). */
export function newLocalId(prefix = 'row'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
