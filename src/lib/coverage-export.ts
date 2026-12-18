import type { ShelterRequest, Shelter } from "./types";

/** Spreadsheet-safe CSV for a coordinator's current shelter needs. */
export function coverageCsv(requests: ShelterRequest[], shelters: Shelter[]): string {
  const names = new Map(shelters.map((shelter) => [shelter.id, shelter.name]));
  const cell = (value: string | number) => {
    let text = String(value);
    if (/^[\s\x00-\x1f]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  const rows: (string | number)[][] = [["Shelter", "Item", "Priority", "Needed by (as recorded)", "Last confirmed (as recorded)", "Requested", "Reserved", "Delivered", "Unreserved need"]];
  for (const request of requests) for (const line of request.items) rows.push([
    names.get(request.shelterId) ?? "Unknown shelter", line.itemType, request.priority,
    request.neededBy, request.lastConfirmedAt, line.requested, line.reserved, line.fulfilled,
    Math.max(0, line.requested - line.reserved - line.fulfilled),
  ]);
  return rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
