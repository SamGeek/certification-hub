import { QuestionBuilderWorkspace } from "../../components/QuestionBuilderWorkspace";

export const dynamic = "force-dynamic";

export default function QuestionBuilderPage() {
  const enabled = process.env.NODE_ENV === "development";
  return (
    <>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Question Builder</p>
        <h1>Composer un questionnaire manuellement</h1>
        <p>Les captures collées sont traitées uniquement en mémoire et ne sont jamais enregistrées.</p>
      </section>
      {!enabled ? (
        <div className="notice notice-error" role="status">Question Builder réservé à l’environnement de développement local.</div>
      ) : <QuestionBuilderWorkspace />}
    </>
  );
}
