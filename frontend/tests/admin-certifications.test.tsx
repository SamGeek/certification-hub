import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AdminCertificationError, certificationCodePattern, clearPendingAttempt, clearPendingDraft, createCertification, createProvider,
  findCertificationBySlug, getCatalogueSettings, listProviders, matchesCertificationAttempt, publishCertification,
  readPendingAttempt, readPendingDraft, savePendingAttempt, savePendingDraft, updateCertification,
  updateCatalogueSettings,
} from "../lib/admin-certifications";

const provider = { id: "provider-1", code: "example", name: "Example" };
const id = "00000000-0000-4000-8000-000000000001";

test("published metadata updates use the existing ID and do not change publication", async () => {
  const input = {
    code: "X1", slug: "x1", name: "Updated", description: null, level: null,
    freeQuestionQuota: 2, availabilityMode: "FREE_ONLY",
  };
  await withApi(async (url, init) => {
    if (String(url).endsWith("/api/auth/me")) return Response.json({ csrfToken: "csrf" });
    assert.equal(String(url), `http://localhost:3000/api/certifications/${id}`);
    assert.equal(init?.method, "PATCH");
    assert.equal(init?.credentials, "include");
    assert.equal(new Headers(init?.headers).get("x-csrf-token"), "csrf");
    assert.deepEqual(JSON.parse(String(init?.body)), input);
    return Response.json({ id });
  }, async () => updateCertification(id, input));
});

test("global pricing settings load and save through a CSRF-protected admin request", async () => {
  let updateSent = false;
  await withApi(async (url, init) => {
    if (String(url).endsWith("/api/auth/me")) return Response.json({ csrfToken: "csrf" });
    if (!init?.method || init.method === "GET") {
      assert.equal(String(url), "http://localhost:3000/api/admin/certifications/catalogue-settings");
      return Response.json({ defaultPriceMinor: null, defaultCurrency: null });
    }
    assert.equal(String(url), "http://localhost:3000/api/admin/certifications/catalogue-settings");
    assert.equal(init.method, "PATCH");
    assert.equal(new Headers(init.headers).get("x-csrf-token"), "csrf");
    assert.deepEqual(JSON.parse(String(init.body)), { defaultPriceMinor: "1000", defaultCurrency: "EUR" });
    updateSent = true;
    return Response.json({ defaultPriceMinor: "1000", defaultCurrency: "EUR" });
  }, async () => {
    assert.deepEqual(await getCatalogueSettings(), { defaultPriceMinor: null, defaultCurrency: null });
    await updateCatalogueSettings("1000", "EUR");
    assert.equal(updateSent, true);
  });
});

test("certification code pattern is valid in HTML Unicode sets mode", () => {
  const pattern = new RegExp(`^(?:${certificationCodePattern})$`, "v");
  assert.equal(pattern.test("GH-600"), true);
  assert.equal(pattern.test("GH.600_A"), true);
  assert.equal(pattern.test("gh-600"), false);
  assert.equal(pattern.test("-600"), false);
});

async function withApi(mock: typeof fetch, run: () => Promise<void>) {
  const originalFetch = globalThis.fetch;
  const originalBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:3000";
  globalThis.fetch = mock;
  try { await run(); } finally {
    globalThis.fetch = originalFetch;
    if (originalBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = originalBase;
  }
}

test("providers use the real API and credentialed session-bound mutations", async () => {
  let count = 0;
  await withApi(async (url, init) => {
    count++;
    assert.equal(init?.credentials, "include");
    if (count === 1) {
      assert.equal(String(url), "http://localhost:3000/api/admin/providers");
      return Response.json([]);
    }
    if (count === 2) {
      assert.equal(String(url), "http://localhost:3000/api/auth/me");
      return Response.json({ csrfToken: "csrf" });
    }
    assert.equal(String(url), "http://localhost:3000/api/admin/providers");
    assert.equal(init?.method, "POST");
    assert.equal(new Headers(init?.headers).get("x-csrf-token"), "csrf");
    assert.equal(new Headers(init?.headers).get("x-requested-with"), "certification-hub");
    assert.deepEqual(JSON.parse(String(init?.body)), { code: "example", name: "Example" });
    return Response.json(provider);
  }, async () => {
    assert.deepEqual(await listProviders(), []);
    assert.deepEqual(await createProvider("example", "Example"), provider);
    assert.equal(count, 3);
  });
});

test("draft creation and explicit publication retry target the same ID", async () => {
  const mutations: Array<{ url: string; method: string | undefined; body: unknown }> = [];
  await withApi(async (url, init) => {
    if (String(url).endsWith("/api/auth/me")) return Response.json({ csrfToken: "csrf" });
    assert.equal(new Headers(init?.headers).get("x-csrf-token"), "csrf");
    assert.equal(init?.credentials, "include");
    mutations.push({ url: String(url), method: init?.method, body: JSON.parse(String(init?.body)) });
    if (mutations.length === 2) return Response.json({ message: "Failed" }, { status: 500 });
    return Response.json({ id });
  }, async () => {
    const input = { providerId: provider.id, code: "X1", slug: "x1", name: "X1", freeQuestionQuota: 0 };
    const draft = await createCertification(input);
    assert.deepEqual(mutations, [{ url: "http://localhost:3000/api/certifications", method: "POST", body: input }]);
    await assert.rejects(publishCertification(draft.id));
    await publishCertification(draft.id);
    assert.deepEqual(mutations.slice(1), Array.from({ length: 2 }, () => ({
      url: `http://localhost:3000/api/certifications/${id}/publication`, method: "PATCH", body: { status: "PUBLISHED" },
    })));
  });
});

test("authorization and missing CSRF are surfaced without sending a mutation", async () => {
  for (const status of [401, 403]) {
    await withApi(async () => new Response(null, { status }), async () => {
      await assert.rejects(createProvider("example", "Example"), (error) => {
        assert.ok(error instanceof AdminCertificationError);
        assert.equal(error.status, status);
        assert.match(error.message, status === 401 ? /reconnectez-vous/ : /permissions ou la configuration/);
        return true;
      });
    });
  }
  await withApi(async () => Response.json({}), async () => {
    await assert.rejects(createProvider("example", "Example"), (error) =>
      error instanceof AdminCertificationError && error.status === 401);
  });
});

test("invalid provider data and unsafe publication identifiers are rejected", async () => {
  await withApi(async () => Response.json([{ code: "x", name: "X" }]), async () => {
    await assert.rejects(listProviders(), /invalide/);
    await assert.rejects(publishCertification("../other"), /invalide/);
  });
});

test("pending draft survives a reload and is cleared after publication", () => {
    const entries = new Map<string, string>();
    const storage = {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => { entries.set(key, value); },
      removeItem: (key: string) => { entries.delete(key); },
    } as Storage;
    assert.equal(readPendingDraft(storage), null);
    assert.equal(savePendingDraft(id, storage), true);
    assert.equal(readPendingDraft(storage), id);
    clearPendingDraft(storage);
    assert.equal(readPendingDraft(storage), null);
    savePendingDraft("../invalid", storage);
    assert.equal(readPendingDraft(storage), null);
    const unavailable = { getItem() { throw new Error(); }, setItem() { throw new Error(); }, removeItem() { throw new Error(); } } as unknown as Storage;
    assert.equal(readPendingDraft(unavailable), null);
    assert.equal(savePendingDraft(id, unavailable), false);
    assert.doesNotThrow(() => clearPendingDraft(unavailable));
});

test("ambiguous create can be checked after 404, late conflict, and reload without publishing", async () => {
  const input = {
    providerId: provider.id, code: "X1", slug: "x1", name: "X1", description: "Description",
    level: "Associate", freeQuestionQuota: 2, completePriceMinor: "12345", currency: "EUR",
  };
  const record = { ...input, id, status: "DRAFT", availabilityMode: "FREE_ONLY" };
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => { entries.set(key, value); },
    removeItem: (key: string) => { entries.delete(key); },
  } as Storage;
  assert.equal(savePendingAttempt(input, storage), true);
  assert.deepEqual(readPendingAttempt(storage), input);
  let lookups = 0;
  let posts = 0;
  await withApi(async (url, init) => {
    if (String(url).endsWith("/api/auth/me")) return Response.json({ csrfToken: "csrf" });
    if (init?.method === "POST") {
      posts++;
      if (posts === 1) throw new Error("response lost");
      return Response.json({ message: "Conflict" }, { status: 409 });
    }
    assert.equal(String(url), "http://localhost:3000/api/admin/certifications/by-slug/x1");
    assert.equal(init?.credentials, "include");
    lookups++;
    return lookups === 1 ? new Response(null, { status: 404 }) : Response.json(record);
  }, async () => {
    await assert.rejects(createCertification(input), (error) => error instanceof AdminCertificationError && error.status === 0);
    await assert.rejects(findCertificationBySlug(input.slug), (error) => error instanceof AdminCertificationError && error.status === 404);
    await assert.rejects(createCertification(input), (error) => error instanceof AdminCertificationError && error.status === 409);
    const recovered = await findCertificationBySlug(input.slug);
    assert.equal(matchesCertificationAttempt(readPendingAttempt(storage)!, recovered), true);
    assert.equal(posts, 2);
    assert.equal(lookups, 2);
  });
  clearPendingAttempt(storage);
  assert.equal(readPendingAttempt(storage), null);
});

test("recovery requires a draft matching every submitted field and expected default", () => {
  const input = {
    providerId: provider.id, code: "X1", slug: "x1", name: "X1", description: "Description",
    level: "Associate", freeQuestionQuota: 2, completePriceMinor: "12345", currency: "EUR",
  };
  const record = { ...input, id, status: "DRAFT", availabilityMode: "FREE_ONLY" };
  assert.equal(matchesCertificationAttempt(input, record), true);
  for (const change of [
    { status: "PUBLISHED" }, { providerId: "other" }, { code: "OTHER" }, { slug: "other" }, { name: "Other" },
    { description: null }, { level: null }, { freeQuestionQuota: 3 }, { completePriceMinor: "12346" },
    { currency: "USD" }, { availabilityMode: "PREORDER" },
  ]) {
    assert.equal(matchesCertificationAttempt(input, { ...record, ...change }), false);
  }
  const minimal = { providerId: provider.id, code: "X1", slug: "x1", name: "X1", freeQuestionQuota: 0 };
  assert.equal(matchesCertificationAttempt(minimal, {
    ...minimal, id, status: "DRAFT", description: null, level: null,
    completePriceMinor: null, currency: null, availabilityMode: "FREE_ONLY",
  }), true);
});
