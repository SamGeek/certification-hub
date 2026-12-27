import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import {
  DELETE,
  GET,
  POST,
  PUT,
} from "../app/api/admin/question-builder/[...segments]/route";
import {
  BuilderApiError,
  extractBuilderImage,
  extractBuilderText,
} from "../lib/admin-question-builder";

test("production Question Builder proxy forwards session, CSRF, and same-origin metadata to configured API", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    ADMIN_API_BASE_URL: "https://api.example.test",
    API_SERVER_BASE_URL: undefined,
  }, async () => {
    await withFetch(async (input, init) => {
      assert.equal(String(input), "https://api.example.test/api/admin/question-builder/packages");
      assert.equal(init?.method, "POST");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("cookie"), "ch_session=session-cookie");
      assert.equal(headers.get("x-csrf-token"), "session-csrf");
      assert.equal(headers.get("x-requested-with"), "certification-hub");
      assert.equal(headers.get("origin"), "https://app.example.test");
      assert.equal(headers.has("authorization"), false);
      return Response.json({ id: "package-1" });
    }, async () => {
      const request = new NextRequest("https://app.example.test/api/admin/question-builder/packages", {
        method: "POST",
        headers: {
          host: "app.example.test",
          "x-forwarded-host": "app.example.test",
          origin: "https://app.example.test",
          "sec-fetch-site": "same-origin",
          cookie: "ch_session=session-cookie",
          "x-csrf-token": "session-csrf",
          "content-type": "application/json",
        },
        body: JSON.stringify({ certificationId: "cert-1", versionLabel: "v1" }),
      });
      const response = await POST(request, { params: Promise.resolve({ segments: ["packages"] }) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { id: "package-1" });
    });
  });
});

test("production proxy uses Docker service URL when configured and does not assume localhost", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    ADMIN_API_BASE_URL: undefined,
    API_SERVER_BASE_URL: "http://backend:3000",
  }, async () => {
    await withFetch(async (input) => {
      assert.equal(String(input), "http://backend:3000/api/admin/question-builder/certifications");
      return Response.json([]);
    }, async () => {
      const request = new NextRequest("https://app.example.test/api/admin/question-builder/certifications", {
        headers: { host: "app.example.test" },
      });
      const response = await GET(request, { params: Promise.resolve({ segments: ["certifications"] }) });
      assert.equal(response.status, 200);
    });
  });
});

test("proxy rejects missing or cross-origin mutations and invalid forwarded hosts", async () => {
  await withEnvironment({ NODE_ENV: "production", ADMIN_API_BASE_URL: "https://api.example.test" }, async () => {
    await withFetch(async () => assert.fail("Invalid origins must not reach the API"), async () => {
      const missingOrigin = new NextRequest("https://app.example.test/api/admin/question-builder/packages", {
        method: "POST",
        headers: { host: "app.example.test" },
      });
      assert.equal((await POST(missingOrigin, { params: Promise.resolve({ segments: ["packages"] }) })).status, 403);
      const crossOrigin = new NextRequest("https://app.example.test/api/admin/question-builder/packages", {
        method: "PUT",
        headers: {
          host: "app.example.test",
          origin: "https://attacker.example",
          "sec-fetch-site": "cross-site",
        },
      });
      assert.equal((await PUT(crossOrigin, { params: Promise.resolve({ segments: ["packages"] }) })).status, 403);
      const forgedHost = new NextRequest("https://app.example.test/api/admin/question-builder/packages", {
        headers: { host: "app.example.test", "x-forwarded-host": "attacker.example" },
      });
      assert.equal((await GET(forgedHost, { params: Promise.resolve({ segments: ["packages"] }) })).status, 403);
    });
    await withFetch(async (input, init) => {
      assert.equal(String(input), "https://api.example.test/api/admin/question-builder/packages/p-1/questions/q-1");
      assert.equal(init?.method, "DELETE");
      return Response.json({ status: "DELETED" });
    }, async () => {
      const deleteRequest = new NextRequest("https://app.example.test/api/admin/question-builder/packages/p-1/questions/q-1", {
        method: "DELETE",
        headers: { host: "app.example.test", origin: "https://app.example.test" },
      });
      assert.equal((await DELETE(deleteRequest, {
        params: Promise.resolve({ segments: ["packages", "p-1", "questions", "q-1"] }),
      })).status, 200);
    });
  });
});

test("proxy fails closed without an API target instead of falling back to localhost", async () => {
  await withEnvironment({ NODE_ENV: "production", ADMIN_API_BASE_URL: undefined, API_SERVER_BASE_URL: undefined }, async () => {
    const request = new NextRequest("https://app.example.test/api/admin/question-builder/certifications", {
      headers: { host: "app.example.test" },
    });
    assert.equal((await GET(request, { params: Promise.resolve({ segments: ["certifications"] }) })).status, 503);
  });
});

test("production proxy rejects configured loopback API targets", async () => {
  await withEnvironment({ NODE_ENV: "production", ADMIN_API_BASE_URL: "http://127.0.0.1:3000" }, async () => {
    await withFetch(async () => assert.fail("Production must not send requests to loopback"), async () => {
      const request = new NextRequest("https://app.example.test/api/admin/question-builder/certifications", {
        headers: { host: "app.example.test" },
      });
      assert.equal((await GET(request, { params: Promise.resolve({ segments: ["certifications"] }) })).status, 404);
    });
  });
});

test("pasted text and screenshot use protected endpoints and retain uncertainty for editing", async () => {
  await withEnvironment({ NEXT_PUBLIC_API_BASE_URL: "https://api.example.test" }, async () => {
    await withFetch(async (input, init) => {
      if (String(input).endsWith("/api/gateway/auth/me")) return Response.json({ csrfToken: "session-csrf" });
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("X-CSRF-Token"), "session-csrf");
      if (String(input).endsWith("/extract-text")) {
        assert.deepEqual(JSON.parse(String(init?.body)), { text: "uncertain source" });
        return Response.json({ questionText: "uncertain source", answerOptions: [], uncertain: true });
      }
      assert.equal(String(input), "/api/admin/question-builder/extract-image");
      const form = init?.body as FormData;
      assert.equal((form.get("image") as File).name, "capture.png");
      assert.equal(headers.has("content-type"), false);
      return Response.json({ questionText: "OCR source", answerOptions: [], uncertain: true });
    }, async () => {
      const text = await extractBuilderText("uncertain source");
      assert.equal(text.uncertain, true);
      const image = await extractBuilderImage(new File(["image bytes"], "capture.png", { type: "image/png" }));
      assert.equal(image.questionText, "OCR source");
      assert.equal(image.uncertain, true);
    });
  });
});

test("builder API keeps authentication and validation failures visible", async () => {
  await withEnvironment({ NEXT_PUBLIC_API_BASE_URL: "https://api.example.test" }, async () => {
    await withFetch(async () => Response.json({ message: "Invalid session" }, { status: 401 }), async () => {
      await assert.rejects(extractBuilderText("source"), (error: unknown) =>
        error instanceof BuilderApiError && error.status === 401);
    });
  });
});

async function withFetch(implementation: typeof fetch, run: () => Promise<void>): Promise<void> {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = implementation;
  try { await run(); } finally { globalThis.fetch = previousFetch; }
}

async function withEnvironment(values: Record<string, string | undefined>, run: () => Promise<void>): Promise<void> {
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try { await run(); } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}
