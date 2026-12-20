export const WORKSPACE_SECTIONS = {
  coverage: { title: "Tonight’s needs", description: "See which shelters need help and plan what can be delivered." },
  runs: { title: "Deliveries", description: "Follow pickups, deliveries, and receipts in one place." },
  exceptions: { title: "Needs attention", description: "Review changed or unconfirmed requests before taking action." },
  points: { title: "Collection points", description: "See what is available at each collection point." },
  manage: { title: "Add stock and requests", description: "Record supplies and tell volunteers what shelters need." },
  team: { title: "Account requests", description: "Review and invite members to your organisation." },
  audit: { title: "Activity and system details", description: "Review activity, checks, and technical information." },
} as const;

export type WorkspaceSection = keyof typeof WORKSPACE_SECTIONS;
export function isWorkspaceSection(value: string): value is WorkspaceSection {
  return Object.prototype.hasOwnProperty.call(WORKSPACE_SECTIONS, value);
}
export function workspacePath(section: WorkspaceSection, mode: "sample" | "live" = "live"): string {
  return mode === "sample" ? (section === "coverage" ? "/demo" : `/demo/${section}`) : `/workspace/${section}`;
}
export function sectionFromPath(pathname: string): WorkspaceSection {
  const match = /^\/(?:workspace|demo)\/([^/]+)\/?$/.exec(pathname);
  return match && isWorkspaceSection(match[1]) ? match[1] : "coverage";
}
