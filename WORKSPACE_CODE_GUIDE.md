# Workspace code guide

The home page shows tonight's needs. The other workspace screens have their own URLs under `/workspace/`: `runs`, `exceptions`, `points`, `manage`, and `audit`. `src/app/workspace/[section]/page.tsx` validates each section and renders the workspace. Browser navigation keeps the current demo state in memory; refreshing the page reloads it.

`src/lib/workspace-navigation.ts` defines the page titles, descriptions, and URLs. `SidebarNav`, `WorkspaceHeader`, and `CoverageSummary` render shared navigation and presentation. `ShiftPlanner` uses the pure calculation in `src/lib/shift-plan.ts`; it never reserves or changes stock.

`ManageWorkspace` owns coordinator form drafts, validation, and accessible controls while sending writes through the dashboard's authenticated API helper. Its damaged-supplies form has independent selectors. `CollectionPoints` and `PracticeDeliveries` render their respective screens. `request-form.ts` validates quantities before submission; server-side validation remains authoritative.

`ExceptionQueue` renders proposed need changes using the pure `buildExceptionQueue` selector. `LiveDeliveries` displays delivery status and printable run sheets; `DeliveryReceiptForms` contains the coordinator's receipt and reconciliation forms. The dashboard keeps mutation handlers and operation IDs so retries reuse the same key, and the API remains responsible for role checks and transactional updates.

`TonightsCoverageDashboard` still owns shared live data, API calls, and some larger views, including ranked requests and the audit view. Further refactoring can move these workflows into smaller components or hooks while keeping the existing server-side authorization and transactional operations intact.

All live business API routes must derive the organisation from the verified session and resolve its table using `tenantTable`; UI visibility is not an authorization check. Sample mode contains fictional, in-memory data. Review `PRODUCTION_REVIEW.md` before using the service beyond a demo.
