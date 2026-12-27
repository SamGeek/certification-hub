import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import {
  DELETE as adminProxyDelete,
  GET as adminProxyGet,
  POST as adminProxyPost,
} from "../app/api/admin/imports/[...segments]/route";
import {
  ImportApiError,
  deleteImportGroup,
  listImportCertifications,
  proposeVersionLabel,
  uploadToVersion,
  uploadImportFiles,
  validateImportFiles,
} from "../lib/admin-imports";

test("timestamp version labels sort by recency", () => {
  assert.equal(proposeVersionLabel(new Date("2026-01-02T03:04:05.006Z")), "20260102T030405-006Z");
  assert.ok(proposeVersionLabel(new Date("2026-01-02T03:04:06Z")) > proposeVersionLabel(new Date("2026-01-02T03:04:05Z")));
});

test("upload chooses an existing version or creates one once and retains it on upload failure", async () => {
  await withEnvironment({ NEXT_PUBLIC_API_BASE_URL: "http://localhost:3000" }, async () => {
    const calls: string[] = [];
    const files = [new File(["%PDF-1"], "first.pdf", { type: "application/pdf" })];
    let selected = "";
    let fail = true;
    await withFetch(async (input, init) => {
      const url = String(input);
      if (url.endsWith("/api/gateway/auth/me")) return Response.json({ csrfToken: "csrf" });
      calls.push(url);
      if (url.endsWith("/packages")) {
        assert.deepEqual(JSON.parse(String(init?.body)), { certificationId: "cert-1", versionLabel: "custom" });
        return Response.json({ id: "new-version", versionLabel: "custom", status: "DRAFT" });
      }
      if (fail) { fail = false; return Response.json({ message: "Failed" }, { status: 500 }); }
      return Response.json({ id: "group", status: "QUEUED", files: [] });
    }, async () => {
      await assert.rejects(uploadToVersion("cert-1", "", "custom", files, (version) => { selected = version.id; }));
      assert.equal(selected, "new-version");
      await uploadToVersion("cert-1", selected, "custom", files, () => assert.fail("must reuse version"));
      await uploadToVersion("cert-1", "existing", "", files, () => assert.fail("must not create version"));
      assert.deepEqual(calls, [
        "/api/admin/imports/packages", "/api/admin/imports/packages/new-version/files",
        "/api/admin/imports/packages/new-version/files", "/api/admin/imports/packages/existing/files",
      ]);
    });
  });
});

test("duplicate version labels provide actionable validation", async () => {
  await withEnvironment({ NEXT_PUBLIC_API_BASE_URL: "http://localhost:3000" }, async () => {
    await withFetch(async (input) => String(input).endsWith("/api/gateway/auth/me")
      ? Response.json({ csrfToken: "csrf" }) : Response.json({ message: "Conflict" }, { status: 409 }), async () => {
      await assert.rejects(uploadToVersion("cert", "", "duplicate", [
        new File(["%PDF-1"], "first.pdf", { type: "application/pdf" }),
      ], () => assert.fail()), /identifiant de version existe déjà/);
    });
  });
});

test("PDF upload limits allow 50 MiB and reject larger files or too many files", () => {
  const file = (size: number) => ({ name: "source.pdf", type: "application/pdf", size }) as File;
  assert.equal(validateImportFiles([file(50 * 1024 * 1024)]), null);
  assert.match(validateImportFiles([file(50 * 1024 * 1024 + 1)])!, /50 Mio/);
  assert.match(validateImportFiles(Array.from({ length: 6 }, () => file(1)))!, /1 et 5/);
});

test("deleting an import group uses the session CSRF token and same-origin API", async () => {
  await withEnvironment({ NEXT_PUBLIC_API_BASE_URL: "http://localhost:3000" }, async () => {
    let calls = 0;
    await withFetch(async (input, init) => {
      calls += 1;
      if (calls === 1) return Response.json({ csrfToken: "session-csrf" });
      assert.equal(String(input), "/api/admin/imports/batches/group-1");
      assert.equal(init?.method, "DELETE");
      assert.equal(init?.credentials, "include");
      assert.equal(new Headers(init?.headers).get("X-CSRF-Token"), "session-csrf");
      return Response.json({ id: "group-1", status: "DELETED" });
    }, async () => {
      assert.deepEqual(await deleteImportGroup("group-1"), { id: "group-1", status: "DELETED" });
      assert.equal(calls, 2);
    });
  });
});

test("same-origin import proxy forwards DELETE and CSRF to the local backend", async () => {
  await withEnvironment({
    NODE_ENV: "development",
    ADMIN_API_BASE_URL: "http://127.0.0.1:3000",
  }, async () => {
    await withFetch(async (input, init) => {
      assert.equal(String(input), "http://127.0.0.1:3000/api/admin/imports/batches/group-1");
      assert.equal(init?.method, "DELETE");
      assert.equal(new Headers(init?.headers).get("cookie"), "ch_session=session-cookie");
      assert.equal(new Headers(init?.headers).get("x-csrf-token"), "session-csrf");
      assert.equal(new Headers(init?.headers).get("x-requested-with"), "certification-hub");
      return Response.json({ id: "group-1", status: "DELETED" });
    }, async () => {
      const request = new NextRequest("http://localhost:3001/api/admin/imports/batches/group-1", {
        method: "DELETE",
        headers: {
          host: "localhost:3001",
          cookie: "ch_session=session-cookie",
          "x-csrf-token": "session-csrf",
          origin: "http://localhost:3001",
        },
      });
      const response = await adminProxyDelete(request, { params: Promise.resolve({ segments: ["batches", "group-1"] }) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { id: "group-1", status: "DELETED" });
    });
  });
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

test("admin import browser calls use same-origin proxy paths", async () => {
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
  await withEnvironment({ NEXT_PUBLIC_API_BASE_URL: "http://localhost:3000" }, async () => {
    let calls = 0;
    await withFetch(async (input, init) => {
      calls++;
      if (calls === 1) {
        assert.equal(String(input), "/api/gateway/auth/me");
        assert.equal(init?.credentials, "include");
        return Response.json({ csrfToken: "session-csrf" });
      }
      assert.equal(String(input), "/api/admin/imports/packages/pkg-1/files");
      assert.equal(init?.method, "POST");
      assert.equal(init?.credentials, "include");
      assert.equal(new Headers(init?.headers).get("X-CSRF-Token"), "session-csrf");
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
});

test("same-origin import proxy forwards the session and CSRF token on localhost", async () => {
  await withEnvironment({
    NODE_ENV: "development",
    ADMIN_API_BASE_URL: "http://127.0.0.1:3000",
  }, async () => {
    await withFetch(async (input, init) => {
      assert.equal(String(input), "http://127.0.0.1:3000/api/admin/imports/certifications");
      assert.equal(new Headers(init?.headers).has("authorization"), false);
      assert.equal(new Headers(init?.headers).get("cookie"), "ch_session=session-cookie");
      assert.equal(new Headers(init?.headers).get("x-csrf-token"), "session-csrf");
      assert.equal(new Headers(init?.headers).get("x-requested-with"), "certification-hub");
      return Response.json([{ id: "cert-1" }]);
    }, async () => {
      const request = new NextRequest("http://localhost:3001/api/admin/imports/certifications", {
        headers: {
          host: "localhost:3001",
          cookie: "ch_session=session-cookie",
          "x-csrf-token": "session-csrf",
        },
      });
      const response = await adminProxyGet(request, { params: Promise.resolve({ segments: ["certifications"] }) });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), [{ id: "cert-1" }]);
    });
  });
});

test("Docker listener URL accepts browser loopback origin without accepting cross-origin requests", async () => {
  await withEnvironment({ NODE_ENV: "development", ADMIN_API_BASE_URL: "http://backend:3000" }, async () => {
    await withFetch(async () => Response.json({ ok: true }), async () => {
      const request = new NextRequest("http://0.0.0.0:3001/api/admin/imports/packages", {
        method: "POST",
        headers: { host: "localhost:3001", "x-forwarded-host": "localhost:3001", origin: "http://localhost:3001", "sec-fetch-site": "same-origin" },
      });
      assert.equal((await adminProxyPost(request, { params: Promise.resolve({ segments: ["packages"] }) })).status, 200);
      const crossOrigin = new NextRequest("http://0.0.0.0:3001/api/admin/imports/packages", {
        method: "POST", headers: { host: "localhost:3001", origin: "http://attacker.example" },
      });
      assert.equal((await adminProxyPost(crossOrigin, { params: Promise.resolve({ segments: ["packages"] }) })).status, 404);
    });
  });
});
test("import proxy rejects production, non-loopback hosts and non-loopback API targets", async () => {
  await withEnvironment({
    NODE_ENV: "production",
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

test("import proxy rejects unsafe requests without a same-origin Origin", async () => {
  await withEnvironment({
    NODE_ENV: "development",
    ADMIN_API_BASE_URL: "http://127.0.0.1:3000",
  }, async () => {
    await withFetch(async () => assert.fail("Mutations without an Origin must not be forwarded"), async () => {
      const request = new NextRequest("http://localhost:3001/api/admin/imports/batches", {
        method: "POST",
        headers: { host: "localhost:3001" },
      });
      assert.equal((await adminProxyPost(request, { params: Promise.resolve({ segments: ["batches"] }) })).status, 404);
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
