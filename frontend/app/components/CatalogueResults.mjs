import { createElement as h } from "react";

function pageHref(page, query) {
  const params = new URLSearchParams({ ...query, page: String(page) });
  return `/?${params.toString()}`;
}

export function CatalogueResults({ records, meta, page, query }) {
  return h(
    "div",
    null,
    h(
      "div",
      { className: "card-grid" },
      ...records.map((certification) =>
        h(
          "article",
          { className: "card", key: certification.id },
          h("p", { className: "eyebrow" }, `${certification.provider.name} · ${certification.code}`),
          h("h2", null, h("a", { href: `/certifications/${encodeURIComponent(certification.slug)}` }, certification.name)),
          h("p", null, certification.description || "Aucune description disponible."),
          h(
            "div",
            { className: "card-meta" },
            h("span", null, certification.level || "Niveau non renseigné"),
            h("span", null, `Quota gratuit : ${certification.freeQuestionQuota}`),
          ),
          h(
            "a",
            { className: "text-link", href: `/certifications/${encodeURIComponent(certification.slug)}` },
            "Voir le détail ",
            h("span", { "aria-hidden": "true" }, "→"),
          ),
        ),
      ),
    ),
    meta && meta.totalPages > 1
      ? h(
          "nav",
          { className: "pagination", "aria-label": "Pagination du catalogue" },
          page > 1
            ? h("a", { className: "button button-secondary", href: pageHref(page - 1, query) }, "Page précédente")
            : h("span", { "aria-hidden": "true" }),
          h("span", { "aria-current": "page" }, `Page ${meta.page} sur ${meta.totalPages}`),
          page < meta.totalPages
            ? h("a", { className: "button button-secondary", href: pageHref(page + 1, query) }, "Page suivante")
            : h("span", { "aria-hidden": "true" }),
        )
      : null,
  );
}
