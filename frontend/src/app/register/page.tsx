import { redirect } from "next/navigation";
import { getSafeRedirectTarget } from "../../lib/urlSafety";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const raw = params?.redirect ? String(params.redirect) : "";
  const safeTarget = getSafeRedirectTarget(raw);
  const redirectQuery = safeTarget !== "/" ? `?redirect=${encodeURIComponent(safeTarget)}` : "";
  redirect(`/signup${redirectQuery}`);
}
