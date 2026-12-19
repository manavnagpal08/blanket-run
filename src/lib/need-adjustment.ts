import type { ItemType, ShelterRequest } from "./types";

/** The displayed default and submitted value must always refer to the same need. */
export function needAdjustmentValue(
  draft: string | undefined,
  request: ShelterRequest,
  itemType: ItemType,
): string {
  return (
    draft ??
    String(
      request.items.find((line) => line.itemType === itemType)?.requested ?? 0,
    )
  );
}
