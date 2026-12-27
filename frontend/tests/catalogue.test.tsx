import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ApiError,
  getCertification,
  getCertificationQuestions,
  searchCertifications,
  submitAdminMutation,
} from "../lib/api";
import type { CatalogueQuery } from "../lib/api";
import { formatPrice } from "../lib/format-price";
import { CatalogueResults } from "../app/components/CatalogueResults";
import {
  CatalogueEmptyState,
  CatalogueErrorState,
  CatalogueLoadingState,
} from "../app/components/CatalogueState";
import AdminCertificationsPage from "../app/admin/certifications/page";
import NewCertificationPage from "../app/admin/certifications/new/page";
import CertificationPage from "../app/certifications/[slug]/page";

const certification = {
  id: "cert-1",
  code: "AZ-900",
  slug: "azure-fundamentals",
  name: "Azure Fundamentals",
  description: "Certification introduction.",
  level: "fundamentals",
  freeQuestionQuota: 25,
  completePriceMinor: "123456",
  currency: "USD",
  availabilityMode: "FREE_ONLY",
  publishedAt: "2026-01-02T00:00:00.000Z",
  provider: { code: "microsoft", name: "Microsoft" },
};

async function withApi(
  fetchImplementation: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const previousBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
  const previousServerBaseUrl = process.env.API_SERVER_BASE_URL;
  const previousFetch = globalThis.fetch;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://catalog.example.test/";
  delete process.env.API_SERVER_BASE_URL;
  globalThis.fetch = fetchImplementation;
  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
    if (previousBaseUrl === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = previousBaseUrl;
    if (previousServerBaseUrl === undefined) delete process.env.API_SERVER_BASE_URL;
    else process.env.API_SERVER_BASE_URL = previousServerBaseUrl;
  }
}

test("catalogue sends backend search, filter and pagination parameters", async () => {
  await withApi(async (url, options) => {
    const requestUrl = url instanceof URL ? url : new URL(url.toString());
    assert.equal(
      requestUrl.href,
      "https://catalog.example.test/api/certifications?page=2&limit=12&q=azure+fundamentals&provider=microsoft&level=associate&sortOrder=ASC",
    );
    assert.equal(options?.cache, "no-store");
    return Response.json({ data: [certification], meta: { page: 2, limit: 12, total: 13, totalPages: 2 } });
  }, async () => {
    const query = {
      page: 2,
      limit: 12,
      q: "azure fundamentals",
      provider: "microsoft",
      level: "associate",
      sortOrder: "ASC",
    } satisfies CatalogueQuery;
    const result = await searchCertifications(query);
    assert.equal(result.data[0].slug, "azure-fundamentals");
    assert.equal(result.meta.totalPages, 2);
  });
});

test("server-rendered catalogue uses the internal API URL when configured", async () => {
  await withApi(async (url) => {
    assert.equal(url.toString(), "http://backend:3000/api/certifications");
    return Response.json({ data: [], meta: { page: 1, limit: 12, total: 0, totalPages: 0 } });
  }, async () => {
    process.env.API_SERVER_BASE_URL = "http://backend:3000";
    await searchCertifications();
  });
});

test("administration catalogue reports real results and network errors without a false 403", async () => {
  await withApi(async () => Response.json({
    data: [certification], meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
  }), async () => {
    const markup = renderToStaticMarkup(await AdminCertificationsPage());
    assert.match(markup, /Azure Fundamentals/);
    assert.doesNotMatch(markup, /403|identité et les rôles ne sont pas disponibles/);
  });
  await withApi(async () => { throw new Error("offline"); }, async () => {
    const markup = renderToStaticMarkup(await AdminCertificationsPage());
    assert.match(markup, /Impossible de charger la liste/);
    assert.match(markup, /could not be reached/);
    assert.doesNotMatch(markup, /403/);
  });
  const creation = renderToStaticMarkup(<NewCertificationPage />);
  assert.match(creation, /Chargement des providers/);
  assert.doesNotMatch(creation, /Formulaire non disponible|Formulaire désactivé/);
});

test("rendered catalogue includes certification navigation and pagination preserving filters", () => {
  const markup = renderToStaticMarkup(
    <CatalogueResults
      records={[certification]}
      meta={{ page: 2, limit: 12, total: 13, totalPages: 2 }}
      page={2}
      query={{ q: "azure", provider: "microsoft", level: "associate" }}
    />,
  );
  assert.match(markup, /Azure Fundamentals/);
  assert.match(markup, /href="\/certifications\/azure-fundamentals"/);
  assert.match(markup, /Page 2 sur 2/);
  assert.match(markup, /href="\/\?q=azure&amp;provider=microsoft&amp;level=associate&amp;page=1"/);
  assert.match(markup, /Quota gratuit : 25/);
});

test("catalogue loading, empty, error and retry states are announced accessibly", () => {
  const loading = renderToStaticMarkup(<CatalogueLoadingState />);
  const empty = renderToStaticMarkup(<CatalogueEmptyState hasFilters={false} />);
  const noResults = renderToStaticMarkup(<CatalogueEmptyState hasFilters />);
  const error = renderToStaticMarkup(<CatalogueErrorState
    message="The catalogue API could not be reached"
    retryHref="/?q=azure&page=2"
  />);
  assert.match(loading, /role="status"/);
  assert.match(loading, /Chargement du catalogue/);
  assert.match(empty, /Le catalogue est vide/);
  assert.match(noResults, /Aucun résultat/);
  assert.match(error, /role="alert"/);
  assert.match(error, /href="\/\?q=azure&amp;page=2"/);
  assert.match(error, /Réessayer/);
});

test("only documented public certification fields are exposed from API responses", async () => {
  await withApi(async () => Response.json({
    ...certification,
    questions: [{ prompt: "premium question" }],
    answers: ["premium answer"],
    explanation: "premium explanation",
    fileUrl: "https://files.example.test/private.pdf",
  }), async () => {
    const detail = await getCertification("azure-fundamentals");
    assert.deepEqual(Object.keys(detail).sort(), Object.keys(certification).sort());
    assert.equal(JSON.stringify(detail).includes("premium"), false);
    assert.equal(JSON.stringify(detail).includes("fileUrl"), false);
  });
});

test("unknown certification slug remains a 404 API error", async () => {
  await withApi(async () => new Response(null, { status: 404 }), async () => {
    await assert.rejects(getCertification("missing"), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 404);
      return true;
    });
  });
});

test("published questions use the requested fixed-size page and preserve answer content", async () => {
  await withApi(async (url) => {
    const requestUrl = url instanceof URL ? url : new URL(url.toString());
    assert.equal(requestUrl.href, "https://catalog.example.test/api/certifications/azure-fundamentals/questions?page=2");
    return Response.json({
      data: [{
        id: "question-11", type: "SINGLE_CHOICE", questionText: "Question prompt",
        answerOptions: [{ optionKey: "A", optionText: "Supplied choice", isCorrect: true }],
        explanationText: "Supplied explanation",
      }],
      meta: { page: 2, limit: 10, total: 11, totalPages: 2 },
    });
  }, async () => {
    const result = await getCertificationQuestions("azure-fundamentals", 2);
    assert.equal(result.data[0].answerOptions[0].optionText, "Supplied choice");
    assert.equal("isCorrect" in result.data[0].answerOptions[0], false);
    assert.deepEqual(result.meta, { page: 2, limit: 10, total: 11, totalPages: 2 });
  });
});

test("certification detail renders the current question page and clear pagination", async () => {
  await withApi(async (url) => {
    const requestUrl = url instanceof URL ? url : new URL(url.toString());
    if (requestUrl.pathname.endsWith("/questions")) {
      return Response.json({
        data: [{
          id: "question-11", type: "SINGLE_CHOICE", questionText: "Current page question",
          answerOptions: [{ optionKey: "A", optionText: "Supplied answer" }],
          explanationText: null,
        }],
        meta: { page: 2, limit: 10, total: 11, totalPages: 2 },
      });
    }
    return Response.json(certification);
  }, async () => {
    const markup = renderToStaticMarkup(await CertificationPage({
      params: Promise.resolve({ slug: certification.slug }),
      searchParams: Promise.resolve({ page: "2" }),
    }));
    assert.match(markup, /Current page question/);
    assert.match(markup, /Page 2 sur 2 · 11 questions/);
    assert.match(markup, /Précédent/);
    assert.match(markup, /Copier/);
  });
});

test("unsafe slug path segments are rejected before making an API request", async () => {
  await withApi(async () => assert.fail("A request must not be made"), async () => {
    await assert.rejects(getCertification(".."), (error) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 404);
      return true;
    });
  });
});

test("admin mutation 403 is surfaced and never treated as success", async () => {
  await withApi(async (_url, options) => {
    assert.equal(options?.method, "POST");
    return Response.json({ message: "Forbidden" }, { status: 403 });
  }, async () => {
    await assert.rejects(
      submitAdminMutation("/api/certifications", "POST", { name: "Example" }),
      (error) => {
        assert.ok(error instanceof ApiError);
        assert.equal(error.status, 403);
        return true;
      },
    );
  });
});

test("price formatting handles minor units without floating point precision loss", () => {
  assert.equal(formatPrice("1000", "EUR"), "10,00 €");
  assert.equal(formatPrice("123456", "USD", "en-US"), "$1,234.56");
  assert.equal(formatPrice("90071992547409931234", "USD", "en-US"), "$900,719,925,474,099,312.34");
  assert.equal(formatPrice("1234", "JPY", "en-US"), "¥1,234");
  assert.equal(formatPrice(null, "USD"), "Non renseigné");
  assert.equal(formatPrice("1000", "not-a-currency"), "Non renseigné");
});

test("network errors are made available to retryable screens", async () => {
  await withApi(async () => { throw new Error("offline"); }, async () => {
    await assert.rejects(searchCertifications(), (error) => {
      assert.ok(error instanceof ApiError);
      assert.match(error.message, /could not be reached/);
      return true;
    });
  });
});
