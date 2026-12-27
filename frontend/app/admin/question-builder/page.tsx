import { QuestionBuilderWorkspace } from "../../components/QuestionBuilderWorkspace";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkBuilderAccess } from "../../../lib/builder-access";

export const dynamic = "force-dynamic";
const loginUrl = `/login?returnTo=${encodeURIComponent("/admin/question-builder")}`;

export default async function QuestionBuilderPage() {
  const sessionCookie = (await cookies()).get("ch_session")?.value;
  const access = await checkBuilderAccess(sessionCookie);
  if (access === "login") redirect(loginUrl);
  if (access === "denied") redirect("/admin/certifications");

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
