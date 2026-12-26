import { redirect } from "next/navigation";
import { localePath, type Locale } from "@/i18n";

export default async function DashboardIndex({ params }: { params: Promise<{ lang: Locale }> }) {
  redirect(localePath((await params).lang, "/dashboard/overview"));
}
