import Link from "next/link";
import { ApiError, searchCertifications } from "../../../lib/api.mjs";
import type { PublicCertification } from "../../../lib/api.mjs";

export const dynamic = "force-dynamic";

export default async function AdminCertificationsPage() {
  let certifications: PublicCertification[] = [];
  let errorMessage: string | null = null;
  try {
    certifications = (await searchCertifications({ page: 1, limit: 100, sortOrder: "ASC" })).data;
  } catch (error) {
    errorMessage = error instanceof ApiError ? error.message : "Erreur inattendue.";
  }

  return (
    <>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Catalogue</p>
        <h1>Gestion des certifications</h1>
        <p>La liste ci-dessous contient uniquement les certifications publiées accessibles via le catalogue public.</p>
      </section>
      <div className="notice notice-error" role="status">
        <h2>Accès d’administration indisponible (403)</h2>
        <p>Les routes de création, modification et publication sont protégées côté serveur et refusées tant que l’identité et les rôles ne sont pas disponibles. Aucune modification ne peut être enregistrée depuis cette interface.</p>
      </div>
      <div className="admin-actions">
        <Link className="button button-secondary" href="/admin/certifications/new">Consulter le formulaire indisponible</Link>
      </div>
      <section aria-labelledby="published-heading">
        <h2 id="published-heading">Certifications publiées</h2>
        {errorMessage ? (
          <div className="notice notice-error" role="alert">
            <p>Impossible de charger la liste : {errorMessage}</p>
            <Link className="button button-secondary" href="/admin/certifications">Réessayer</Link>
          </div>
        ) : certifications.length === 0 ? (
          <p className="notice" role="status">Aucune certification publiée.</p>
        ) : (
          <ul>
            {certifications.map((certification) => (
              <li key={certification.id}>
                <Link href={`/certifications/${encodeURIComponent(certification.slug)}`}>{certification.name} ({certification.code})</Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
