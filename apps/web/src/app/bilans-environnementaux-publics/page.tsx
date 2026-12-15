import { PublicEnvironmentalReports } from "@/components/pilotage/organization-environmental-reports";
export default async function PublicEnvironmentalReportsPage({ searchParams }: { searchParams: Promise<{ entryId?: string }> }) {
  const { entryId } = await searchParams;
  return <main className="mx-auto max-w-4xl p-4"><PublicEnvironmentalReports entryId={entryId} /></main>;
}
