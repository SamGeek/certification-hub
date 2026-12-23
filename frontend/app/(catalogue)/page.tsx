import { CatalogueResults } from "../components/CatalogueResults";
import { CatalogueEmptyState, CatalogueErrorState } from "../components/CatalogueState";
import { ApiError, searchCertifications } from "../../lib/api";
import type { CatalogueMeta, CatalogueQuery, PublicCertification } from "../../lib/api";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function pageHref(page: number, query: Record<string, string>) {
  const params = new URLSearchParams({ ...query, page: String(page) });
  return `/?${params.toString()}`;
}

export default async function Home({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const query: Record<string, string> = {
    q: first(params.q).slice(0, 100),
    provider: first(params.provider),
    level: first(params.level),
  };
  const parsedPage = Number.parseInt(first(params.page), 10);
  const page = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  let records: PublicCertification[] = [];
  let meta: CatalogueMeta | null = null;
  let errorMessage: string | null = null;

  try {
    const result = await searchCertifications({
      page,
      limit: 12,
      q: query.q,
      provider: query.provider,
      level: query.level,
      sortOrder: "ASC",
    } satisfies CatalogueQuery);
    records = result.data;
    meta = result.meta;
  } catch (error) {
    errorMessage = error instanceof ApiError
      ? error.message
      : "Une erreur inattendue empêche le chargement du catalogue.";
  }

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Certification Hub · Catalogue</p>
        <h1>Trouvez votre prochaine certification</h1>
        <p>Explorez les certifications et consultez les informations de disponibilité publiées.</p>
      </section>
      <section aria-labelledby="catalogue-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Explorer</p>
            <h2 id="catalogue-heading">Catalogue des certifications</h2>
          </div>
          {meta && <p className="result-count" role="status">{meta.total} certification{meta.total === 1 ? "" : "s"}</p>}
        </div>
        <form className="filters" action="/" method="get">
          <label>
            Recherche
            <input name="q" type="search" maxLength={100} defaultValue={query.q} placeholder="Nom, code ou description" />
          </label>
          <label>
            Provider (code)
            <input name="provider" maxLength={64} defaultValue={query.provider} placeholder="Ex. microsoft" />
          </label>
          <label>
            Niveau
            <input name="level" maxLength={64} defaultValue={query.level} placeholder="Ex. associate" />
          </label>
          <button type="submit">Rechercher</button>
        </form>
        {errorMessage ? (
          <CatalogueErrorState message={errorMessage} retryHref={pageHref(page, query)} />
        ) : meta?.total === 0 || records.length === 0 ? (
          <CatalogueEmptyState hasFilters={Boolean(query.q || query.provider || query.level || page > 1)} />
        ) : (
          <CatalogueResults records={records} meta={meta} page={page} query={query} />
        )}
      </section>
    </>
  );
}
