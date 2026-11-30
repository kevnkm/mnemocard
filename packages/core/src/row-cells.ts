/**
 * A row's cells moved from one column order to another, matching columns by id.
 * Columns added since are empty; columns removed since are dropped. Used when cells
 * written for the columns as they were land after the user changed the columns.
 */
export function alignCells(
  content: readonly string[],
  fromIds: readonly string[],
  toIds: readonly string[]
): string[] {
  return toIds.map((id) => {
    const i = fromIds.indexOf(id);
    return i === -1 ? '' : (content[i] ?? '');
  });
}
