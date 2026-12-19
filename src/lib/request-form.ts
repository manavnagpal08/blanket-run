import type { ItemType } from "./types";

/** Return null when quantities cannot form a valid, non-empty request. */
export function parseRequestQuantities(
  blankets: string,
  jackets: string,
): Array<{ itemType: ItemType; requested: number }> | null {
  if (![blankets, jackets].every((value) => /^\d+$/.test(value))) return null;
  const items = [
    { itemType: "blankets" as const, requested: Number(blankets) },
    { itemType: "jackets" as const, requested: Number(jackets) },
  ];
  if (
    items.some(
      ({ requested }) => !Number.isSafeInteger(requested) || requested > 100000,
    )
  )
    return null;
  const requested = items.filter((item) => item.requested > 0);
  return requested.length ? requested : null;
}
