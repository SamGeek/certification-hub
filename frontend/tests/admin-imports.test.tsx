import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { GET as adminProxyGet } from "../app/api/admin/imports/[...segments]/route";
import {
  ImportApiError,
  listImportCertifications,
  uploadImportFiles,
  validateImportFiles,
} from "../lib/admin-imports";

test("PDF upload limits allow 50 MiB and reject larger files or too many files", () => {
  const file = (size: number) => ({ name: "source.pdf", type: "application/pdf", size }) as File;
  assert.equal(validateImportFiles([file(50 * 1024 * 1024)]), null);
  assert.match(validateImportFiles([file(50 * 1024 * 1024 + 1)])!, /50 Mio/);
  assert.match(validateImportFiles(Array.from({ length: 6 }, () => file(1)))!, /1 et 5/);
});

async function withFetch(
  implementation: typeof fetch,
  run: () => Promise<void>,
): Promise<void> {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = implementation;
  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
  }
}

async function withEnvironment(
  values: Record<string, string | undefined>,
  run: () => Promise<void>,
): Promise<void> {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  );
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("admin import browser calls use same-origin proxy paths and keep token server-side", async () => {
  await withFetch(async (input, init) => {
    assert.equal(String(input), "/api/admin/imports/certifications");
    assert.equal(init?.cache, "no-store");
    assert.equal(new Headers(init?.headers).has("authorization"), false);
    return Response.json([{ id: "cert-1", code: "X1", name: "Example", status: "PUBLISHED", provider: { name: "Provider" } }]);
  }, async () => {
    const records = await listImportCertifications();
    assert.equal(records[0].id, "cert-1");
  });
});

test("multipart upload repeats the private files field and leaves its boundary to fetch", async () => {
  await withFetch(async (input, init) => {
    assert.equal(String(input), "/api/admin/imports/packages/pkg-1/files");
    assert.equal(init?.method, "POST");
    const body = init?.body as FormData;
    assert.equal(body.getAll("files").length, 2);
    assert.equal(new Headers(init?.headers).has("content-type"), false);
    return Response.json({ id: "group-1", status: "QUEUED", files: [] });
  }, async () => {
    await uploadImportFiles("pkg-1", [
      new File(["%PDF-1"], "first.pdf", { type: "application/pdf" }),
      new File(["%PDF-2"], "second.pdf", { type: "application/pdf" }),
    ]);
  });
});

test("same-origin import proxy adds only its server-configured token on localhost", async () => {
  await withEnvironment({
    NODE_ENV: "development",
    ADMIN_DEV_TOKEN: "x".repeat(32),
    ADMIN_API_BASE_URL: "http://127.0.0.1:3000",
  }, async () => {
    await withFetch(async (input, init) => {
      assert.equal(String(input), "http://127.0.0.1:3000/api/admin/imports/certifications");
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        ["Bea", "rer ", "x".repeat(32)].join(""),
      );
      return Response.json([{ id: "cert-1" }]);
    }, async () => {
      const request = new NextRequest("http://localhost:3001/api/admin/imports/certifications", {
        headers: { host: "localhost:3001" },
      });
      const response = await adminProxyGet(request, { params: Promise.resolve({ segments: ["certifications"] }) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), [{ id: "cert-1" }]);
    });
  });
});

test("import proxy rejects production, non-loopback hosts and non-loopback API targets", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    ADMIN_DEV_TOKEN: "x".repeat(32),
    ADMIN_API_BASE_URL: "http://127.0.0.1:3000",
  }, async () => {
    await withFetch(async () => assert.fail("Production must not proxy imports"), async () => {
      const request = new NextRequest("http://example.test/api/admin/imports/certifications", {
        headers: { host: "example.test" },
      });
      assert.equal((await adminProxyGet(request, { params: Promise.resolve({ segments: ["certifications"] }) })).status, 404);
    });
  });

  await withEnvironment({
    NODE_ENV: "development",
    ADMIN_DEV_TOKEN: "x".repeat(32),
    ADMIN_API_BASE_URL: "https://external.example",
  }, async () => {
    await withFetch(async () => assert.fail("A non-loopback API must not receive the token"), async () => {
      const request = new NextRequest("http://localhost:3001/api/admin/imports/certifications", {
        headers: { host: "localhost:3001" },
      });
      assert.equal((await adminProxyGet(request, { params: Promise.resolve({ segments: ["certifications"] }) })).status, 404);
    });
  });

  await withEnvironment({
    NODE_ENV: "development",
    ADMIN_DEV_TOKEN: "x".repeat(32),
    ADMIN_API_BASE_URL: "http://127.0.0.1:3000",
  }, async () => {
    await withFetch(async () => assert.fail("Cross-origin browser requests must not use the local token"), async () => {
      const request = new NextRequest("http://localhost:3001/api/admin/imports/certifications", {
        headers: {
          host: "localhost:3001",
          origin: "http://attacker.example",
          "sec-fetch-site": "cross-site",
        },
      });
      assert.equal((await adminProxyGet(request, { params: Promise.resolve({ segments: ["certifications"] }) })).status, 404);
    });
  });
});

test("admin import API surfaces safe server validation errors", async () => {
  await withFetch(async () => Response.json({ message: "Duplicate PDF" }, { status: 409 }), async () => {
    await assert.rejects(listImportCertifications(), (error) => {
      assert.ok(error instanceof ImportApiError);
      assert.equal(error.status, 409);
      assert.equal(error.message, "Duplicate PDF");
      return true;
    });
  });
});
