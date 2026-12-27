import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { DASHBOARD_PATH } from "@/lib/home-route";

type Query = Record<string, string | string[] | undefined>;

export default async function Home({ searchParams }: { searchParams: Promise<Query> }) {
  const host = (await headers()).get("host")?.split(":")[0].toLowerCase();
  const adminBase = process.env.NEXT_PUBLIC_ADMIN_WEB_BASE_URL;
  const adminHost = process.env.ADMIN_WEB_HOST || (adminBase && URL.parse(adminBase)?.hostname) || "admin.localhost";
  const path = host === adminHost.toLowerCase() ? DASHBOARD_PATH : "/welcome";
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, item);
  }
  redirect(query.size ? path + "?" + query : path);
}
