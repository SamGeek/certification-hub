import { createElement as h } from "react";

export function CatalogueLoadingState() {
  return h("p", { className: "notice", role: "status" }, "Chargement du catalogue…");
}

export function CatalogueEmptyState({ hasFilters }) {
  return h(
    "div",
    { className: "notice", role: "status" },
    h("h3", null, hasFilters ? "Aucun résultat" : "Le catalogue est vide"),
    h(
      "p",
      null,
      hasFilters
        ? "Essayez d’autres termes ou retirez un filtre."
        : "Les certifications publiées apparaîtront ici.",
    ),
  );
}

export function CatalogueErrorState({ message, retryHref }) {
  return h(
    "div",
    { className: "notice notice-error", role: "alert" },
    h("p", null, h("strong", null, "Impossible de charger le catalogue."), ` ${message}`),
    h("a", { className: "button button-secondary", href: retryHref }, "Réessayer"),
  );
}
