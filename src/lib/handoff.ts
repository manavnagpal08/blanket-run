/** A private-by-default handoff: aggregate counts only, no shelter or volunteer names. */
export function buildHandoff(input: { syncedAt: Date; blankets: number; jackets: number; outstanding: number; reserved: number; fulfilled: number; writtenOff: number; unresolved: number }): string {
  return ["Blanket Run — shift handoff", `Snapshot: ${input.syncedAt.toISOString()}`, `Available: ${input.blankets} blankets, ${input.jackets} jackets`, `Unreserved need: ${input.outstanding}`, `Reserved: ${input.reserved}`, `Self-reported delivered: ${input.fulfilled}`, `Written off: ${input.writtenOff}`, `Unresolved need changes: ${input.unresolved}`, "Counts are a snapshot; refresh before making a claim."].join("\n");
}
