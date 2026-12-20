import { notFound } from "next/navigation";
import { TonightsCoverageDashboard } from "@/components/TonightsCoverageDashboard";
import { isWorkspaceSection, WORKSPACE_SECTIONS } from "@/lib/workspace-navigation";

export function generateStaticParams() {
  return Object.keys(WORKSPACE_SECTIONS).filter((section) => section !== "coverage").map((section) => ({ section }));
}
export default async function DemoSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isWorkspaceSection(section) || section === "coverage") notFound();
  return <main><TonightsCoverageDashboard initialMode="sample" initialSection={section} /></main>;
}
