import { notFound } from "next/navigation";
import { TonightsCoverageDashboard } from "@/components/TonightsCoverageDashboard";
import { isWorkspaceSection, WORKSPACE_SECTIONS } from "@/lib/workspace-navigation";

export function generateStaticParams() {
  return Object.keys(WORKSPACE_SECTIONS).filter((section) => section !== "coverage").map((section) => ({ section }));
}

export default async function WorkspacePage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isWorkspaceSection(section)) notFound();
  return <main><TonightsCoverageDashboard initialSection={section} /></main>;
}
