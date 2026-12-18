/** Local age check only; concurrent changes can occur immediately after a read. */
export function isSnapshotRecent(lastSyncedAt: Date | null, nowMs: number, maxAgeMs = 5 * 60_000): boolean {
  if (!lastSyncedAt || !Number.isFinite(lastSyncedAt.getTime())) return false;
  const age = nowMs - lastSyncedAt.getTime();
  return age >= 0 && age < maxAgeMs;
}
