import { QuestionBuilderWorkspace } from "../../components/QuestionBuilderWorkspace";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";
const loginUrl = `/login?returnTo=${encodeURIComponent("/admin/question-builder")}`;

export default async function QuestionBuilderPage() {
  const backend = process.env.API_SERVER_BASE_URL ?? process.env.ADMIN_API_BASE_URL;
  const sessionCookie = (await cookies()).get("ch_session")?.value;
  if (!backend || !sessionCookie) redirect(loginUrl);

  let authorized = false;
  try {
    const url = new URL("/api/auth/me", backend);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) redirect(loginUrl);
    if (url.protocol === "http:" && !["localhost", "127.0.0.1", "::1", "backend"].includes(url.hostname)) {
      redirect(loginUrl);
    }
    if (process.env.NODE_ENV === "production" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname)) {
      redirect(loginUrl);
    }
    const response = await fetch(url, {
      headers: { cookie: `ch_session=${encodeURIComponent(sessionCookie)}` },
      cache: "no-store",
    });
    if (response.status === 401) redirect(loginUrl);
    if (!response.ok) redirect("/admin/certifications");
    const identity = await response.json() as { permissions?: unknown };
    authorized = Array.isArray(identity.permissions) && identity.permissions.includes("content:edit");
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    redirect("/admin/certifications");
  }
  if (!authorized) redirect("/admin/certifications");

  return (
    <>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Question Builder</p>
        <h1>Composer un questionnaire manuellement</h1>
        <p>Les captures collées sont traitées uniquement en mémoire et ne sont jamais enregistrées.</p>
      </section>
      <QuestionBuilderWorkspace />
    </>
  );
}
