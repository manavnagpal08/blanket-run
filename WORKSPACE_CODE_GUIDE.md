# Workspace code guide

The home page shows tonight's needs. The other workspace screens have their own URLs under `/workspace/`: `runs`, `exceptions`, `points`, `manage`, and `audit`. `src/app/workspace/[section]/page.tsx` validates each section and renders the workspace. Browser navigation keeps the current demo state in memory; refreshing the page reloads it.

`src/lib/workspace-navigation.ts` defines the page titles, descriptions, and URLs. `SidebarNav`, `WorkspaceHeader`, and `CoverageSummary` render shared navigation and presentation. `ShiftPlanner` uses the pure calculation in `src/lib/shift-plan.ts`; it never reserves or changes stock.

`TonightsCoverageDashboard` currently owns the shared workspace state and most forms and actions. It remains larger than desirable: further refactoring should move each workflow into a separate component or hook while keeping the existing server-side authorization and transactional operations intact.

All live business API routes must derive the organisation from the verified session and resolve its table using `tenantTable`; UI visibility is not an authorization check. Sample mode contains fictional, in-memory data. Review `PRODUCTION_REVIEW.md` before using the service beyond a demo.
