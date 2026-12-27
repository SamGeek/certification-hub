import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ApiError, getCertification, getCertificationQuestions } from "../../../lib/api";
import type { PublicCertification, PublicQuestionResult } from "../../../lib/api";
import { formatPrice } from "../../../lib/format-price";
import { QuestionCopyButton } from "../../components/QuestionCopyButton";

const availabilityLabels: Record<string, string> = {
  FREE_ONLY: "Gratuit uniquement",
  COMPLETE_FOR_SALE: "Contenu complet proposé à la vente",
  PREORDER: "Précommande indiquée dans le catalogue",
  COMPLETE_AVAILABLE: "Contenu complet indiqué comme disponible",
};

const loadCertification = cache(async (slug: string): Promise<PublicCertification | null> => {
  try {
    return await getCertification(slug);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  let certification: PublicCertification | null;
  try {
    certification = await loadCertification(slug);
  } catch {
    return { title: "Certification Hub" };
  }
  if (!certification) return { title: "Certification introuvable | Certification Hub" };
  return { title: `${certification.name} | Certification Hub` };
}

export default async function CertificationPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const page = query.page && /^[1-9]\d*$/.test(query.page) ? Number(query.page) : 1;
  let certification: PublicCertification | null = null;
  let errorMessage: string | null = null;
  let questions: PublicQuestionResult | null = null;
  let questionsError: string | null = null;

  try {
    certification = await loadCertification(slug);
  } catch (error) {
    errorMessage = error instanceof ApiError
      ? error.message
      : "Une erreur inattendue empêche le chargement de cette certification.";
  }
  if (certification) {
    try {
      questions = await getCertificationQuestions(slug, page);
    } catch (error) {
      questionsError = error instanceof ApiError
        ? error.message
        : "Une erreur inattendue empêche le chargement des questions.";
    }
  }

  if (!certification && !errorMessage) notFound();

  if (!certification) {
    return (
      <>
        <Link className="detail-back" href="/">← Retour au catalogue</Link>
        <div className="notice notice-error" role="alert">
          <h1>Impossible de charger la certification</h1>
          <p>{errorMessage}</p>
          <Link className="button button-secondary" href={`/certifications/${encodeURIComponent(slug)}`}>Réessayer</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <Link className="detail-back" href="/">← Retour au catalogue</Link>
      <article className="detail-card">
        <p className="eyebrow">{certification.provider.name} · {certification.provider.code}</p>
        <h1>{certification.name}</h1>
        <p className="eyebrow">{certification.code}</p>
        <p className="description">{certification.description || "Aucune description disponible."}</p>
        <dl className="detail-grid">
          <div><dt>Niveau</dt><dd>{certification.level || "Non renseigné"}</dd></div>
          <div><dt>Quota de questions gratuit</dt><dd>{certification.freeQuestionQuota}</dd></div>
          <div><dt>Prix complet affiché par le catalogue</dt><dd>{formatPrice(certification.completePriceMinor, certification.currency)}</dd></div>
          <div><dt>Devise</dt><dd>{certification.currency || "Non renseignée"}</dd></div>
          <div><dt>Disponibilité du catalogue</dt><dd>{availabilityLabels[certification.availabilityMode] ?? certification.availabilityMode}</dd></div>
          <div><dt>Publication</dt><dd>{certification.publishedAt ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "UTC" }).format(new Date(certification.publishedAt)) : "Non renseignée"}</dd></div>
        </dl>
        <p className="access-note">Cette page présente les informations du catalogue. Elle ne vérifie ni ne confère aucun droit d’accès au contenu complet.</p>
      </article>
      <section className="detail-card" aria-labelledby="published-questions-heading">
        <h2 id="published-questions-heading">Questions de la version publiée (aperçu gratuit)</h2>
        {questionsError ? <p className="notice notice-error" role="alert">{questionsError}</p>
          : !questions || questions.meta.total === 0 ? <p>Aucune question publiée pour le moment.</p> : (
            <>
              <p>Page {questions.meta.page} sur {Math.max(questions.meta.totalPages, 1)} · {questions.meta.total} questions</p>
              <ol className="published-question-list">
                {questions.data.map((question) => (
                  <li key={question.id} className="question-review">
                    <div className="section-heading">
                      <h3>{question.questionText}</h3>
                      <QuestionCopyButton question={question} />
                    </div>
                    {question.answerOptions.length > 0 && <ul>
                      {question.answerOptions.map((option, index) => (
                        <li key={`${question.id}-${index}`}>
                          {option.optionKey ? `${option.optionKey}. ` : ""}{option.optionText}
                        </li>
                      ))}
                    </ul>}
                    {question.explanationText && <p>{question.explanationText}</p>}
                  </li>
                ))}
              </ol>
              <nav className="pagination" aria-label="Pages de questions">
                {questions.meta.page > 1 && <Link href={`/certifications/${encodeURIComponent(slug)}?page=${questions.meta.page - 1}`}>← Précédent</Link>}
                {questions.meta.page < questions.meta.totalPages && <Link href={`/certifications/${encodeURIComponent(slug)}?page=${questions.meta.page + 1}`}>Suivant →</Link>}
              </nav>
            </>
          )}
      </section>
    </>
  );
}
