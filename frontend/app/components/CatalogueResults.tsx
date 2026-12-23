import Link from "next/link";
import type { ReactElement } from "react";
import type { CatalogueMeta, PublicCertification } from "../../lib/api";

type CatalogueResultsProps = {
  records: PublicCertification[];
  meta: CatalogueMeta | null;
  page: number;
  query: Record<string, string>;
};

function pageHref(page: number, query: Record<string, string>): string {
  const params = new URLSearchParams({ ...query, page: String(page) });
  return `/?${params.toString()}`;
}

export function CatalogueResults({
  records,
  meta,
  page,
  query,
}: CatalogueResultsProps): ReactElement {
  return (
    <>
      <div className="card-grid">
        {records.map((certification) => (
          <article className="card" key={certification.id}>
            <p className="eyebrow">{certification.provider.name} · {certification.code}</p>
            <h2>
              <Link href={`/certifications/${encodeURIComponent(certification.slug)}`}>
                {certification.name}
              </Link>
            </h2>
            <p>{certification.description || "Aucune description disponible."}</p>
            <div className="card-meta">
              <span>{certification.level || "Niveau non renseigné"}</span>
              <span>Quota gratuit : {certification.freeQuestionQuota}</span>
            </div>
            <Link
              className="text-link"
              href={`/certifications/${encodeURIComponent(certification.slug)}`}
            >
              Voir le détail <span aria-hidden="true">→</span>
            </Link>
          </article>
        ))}
      </div>
      {meta && meta.totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination du catalogue">
          {page > 1
            ? <Link className="button button-secondary" href={pageHref(page - 1, query)}>Page précédente</Link>
            : <span aria-hidden="true" />}
          <span aria-current="page">Page {meta.page} sur {meta.totalPages}</span>
          {page < meta.totalPages
            ? <Link className="button button-secondary" href={pageHref(page + 1, query)}>Page suivante</Link>
            : <span aria-hidden="true" />}
        </nav>
      )}
    </>
  );
}
