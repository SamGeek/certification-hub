import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ApiError, getCertification } from "../../../lib/api.mjs";
import type { PublicCertification } from "../../../lib/api.mjs";
import { formatPrice } from "../../../lib/format-price.mjs";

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

export default async function CertificationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let certification: PublicCertification | null = null;
  let errorMessage: string | null = null;

  try {
    certification = await loadCertification(slug);
  } catch (error) {
    errorMessage = error instanceof ApiError
      ? error.message
      : "Une erreur inattendue empêche le chargement de cette certification.";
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
    </>
  );
}
