import { WORKSPACE_SECTIONS, type WorkspaceSection } from "@/lib/workspace-navigation";

export function WorkspaceHeader({ section }: { section: WorkspaceSection }) {
  const { title, description } = WORKSPACE_SECTIONS[section];
  return <header className="dashboard-intro mb-6 rounded-3xl border border-emerald-900/10 px-5 py-6 sm:px-7">
    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Blanket Run</p>
    <h1 className="display-heading mt-2 text-3xl font-bold text-stone-900 sm:text-4xl">{title}</h1>
    <p className="mt-2 max-w-xl text-sm leading-6 text-stone-700">{description}</p>
  </header>;
}
