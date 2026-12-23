import Link from "next/link";
import type { ReactElement } from "react";

export function CatalogueLoadingState(): ReactElement {
  return <p className="notice" role="status">Chargement du catalogue…</p>;
}

export function CatalogueEmptyState({ hasFilters }: { hasFilters: boolean }): ReactElement {
  return (
    <div className="notice" role="status">
      <h3>{hasFilters ? "Aucun résultat" : "Le catalogue est vide"}</h3>
      <p>
        {hasFilters
          ? "Essayez d’autres termes ou retirez un filtre."
          : "Les certifications publiées apparaîtront ici."}
      </p>
    </div>
  );
}

export function CatalogueErrorState({
  message,
  retryHref,
}: {
  message: string;
  retryHref: string;
}): ReactElement {
  return (
    <div className="notice notice-error" role="alert">
      <p><strong>Impossible de charger le catalogue.</strong> {message}</p>
      <Link className="button button-secondary" href={retryHref}>Réessayer</Link>
    </div>
  );
}
