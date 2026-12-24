# Certification Hub

Multi-certification platform for certification exam preparation.

## Repository layout

- `docs/`: product, UX, architecture and data-model specifications.
- `prisma/schema.prisma`: PostgreSQL data model.
- `backend/`: NestJS API (modular monolith).
- `frontend/`: Next.js App Router catalogue and administration shell.
- `compose.yaml`: complete local Docker development environment.

## Local development with Docker (recommended)

Requirements: Docker Desktop with Docker Compose. Node.js, Poppler and Tesseract do not need to be installed on the Mac.

1. Create the local environment files:

   ```bash
   cp backend/.env.example backend/.env
   cp frontend/.env.example frontend/.env.local
   ```

2. Generate a local-only token:

   ```bash
   openssl rand -hex 32
   ```

   Put the same generated value in `ADMIN_DEV_TOKEN` in both `backend/.env` and `frontend/.env.local`. In `backend/.env`, keep a dedicated `ADMIN_DEV_OPERATOR_EMAIL`. In `frontend/.env.local`, set `ADMIN_API_BASE_URL=http://backend:3000` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:3000`. Do not prefix the token with `NEXT_PUBLIC_`, and never commit either environment file.

3. Start the stack:

   ```bash
   docker compose up --build
   ```

   Compose starts PostgreSQL, the Node 22 backend with Poppler and Tesseract English/French, and the Next.js frontend. The backend applies committed Prisma migrations and generates Prisma Client on startup. Source code is bind-mounted for hot reload.

4. Open:

   - Frontend: [http://localhost:3001](http://localhost:3001)
   - PDF import workspace: [http://localhost:3001/admin/imports](http://localhost:3001/admin/imports)
   - API health: [http://localhost:3000/api/health](http://localhost:3000/api/health)

The application ports are published only on host loopback. PDF files are stored in the persistent private `import_storage` Docker volume, PostgreSQL data in `postgres_data`. Do not use `docker compose down -v` unless you intentionally want to delete these local databases and imported files.

Useful commands:

```bash
docker compose ps
docker compose logs -f backend
docker compose logs -f frontend
docker compose exec backend tesseract --list-langs
docker compose down
```

To stop containers without deleting data, use `docker compose down`. To rebuild after Dockerfile or dependency changes, use `docker compose up --build`.

### Local PDF import behavior

The local import workflow requires a random token of at least 32 bytes and a dedicated operator email configured server-side. The backend provisions this operator and its ADMIN role from server-side configuration; the browser never receives the token or supplies an identity or role. The frontend same-origin proxy forwards the token server-side and only accepts loopback browser hosts. Its Docker backend target is restricted to the fixed Compose service name. The API guard remains fail-closed outside development or without the configured token.

The worker processes queued PDFs asynchronously in the API process. Poppler extracts selectable text per page; Tesseract English and French OCR is used only when a page has no meaningful selectable text. OCR is transcription only. Unrecognized layouts and OCR pages require review against the retained page transcript; manual corrections must faithfully reflect the source and must not generate or complete content. Uploads accept up to five PDFs per batch, at most 50 MiB each and 1,000 pages each. Publication requires every file to finish and the batch to be explicitly validated.

## Running tests

Backend and frontend scripts are documented in their respective package manifests. CI runs lint, tests and production builds.

Deployments use `prisma migrate deploy`, never `migrate dev`.

## Identity API

The backend exposes `POST /api/auth/register` (`email`, `displayName`, `password`),
`verify-email` (`token`), `resend-verification` (`email`), `login` (`email`,
`password`), `forgot-password` (`email`), `reset-password` (`token`, `password`),
and `logout`; `GET /api/auth/me` returns the current profile. Passwords must be
12–128 characters. Registration, resend and forgot return the same generic
response whether an account is eligible or not. Public input cannot set roles,
status or verification. Verification links expire after 24 hours; reset links
expire after one hour. New links replace previous links of the same kind.

All POSTs require an exact `Origin` in `CORS_ORIGINS` and the header
`X-Requested-With: certification-hub`. Login returns `csrfToken` and sets
HttpOnly, SameSite=Lax cookies scoped to `/api/auth` (Secure except in
development). Send credentials on requests. Logout additionally requires the
`X-CSRF-Token` header; `/me` returns the CSRF token for a valid session after a
page reload. Cookies require a same-site frontend and API; use HTTPS in
production. `/me` returns effective `roles` and `permissions`: all users get
`account:read`, CONTENT_EDITOR gets `content:edit`, and ADMIN inherits that
role and also gets `admin:access`. These describe identity, not a replacement
for server-side route authorization. Existing admin/import routes remain
protected by their separate development-only guard.

Set `AUTH_PUBLIC_URL` to the frontend's public HTTPS base URL and configure
`SMTP_URL` and `SMTP_FROM`. SMTP requires TLS (STARTTLS or SMTPS) with normal
certificate verification. Credentials belong in environment secrets, not
source control. In development only, `AUTH_MAIL_DIR` writes private local mail
files instead of using SMTP; these contain live tokens and must not be shared
or committed. Delete them after use. The links target `/verify-email` and
`/reset-password` on the frontend; this change does not implement those pages.
Avoid logging link query strings, and use a restrictive referrer policy on any
future pages consuming them.

Delivery is asynchronous and best-effort, not a durable queue. Failures are
logged without addresses, links or error details; monitor these warnings and
configure a reliable SMTP service. Messages can be lost on process shutdown,
are not automatically retried, and mail configuration errors surface only on
delivery attempts. Verify SMTP TLS and delivery in the target environment;
the tests do not exercise an external SMTP server. Generic responses do not
guarantee constant-time behavior. Per-process IP/route limits (20 requests per 15
minutes) are a baseline, not a distributed limiter; use a trusted edge limiter
in multi-instance deployments and account for reverse-proxy IP handling.
Expired records may need periodic operational
cleanup. Session expiry is configured with `AUTH_SESSION_TTL_SECONDS` (300 to
2592000; default 604800). The migration normalizes existing email addresses and
fails if they collide; resolve duplicate accounts before deployment.

For PostgreSQL identity integration tests, apply migrations to an isolated
database, then run `AUTH_TEST_DATABASE_URL=... npm --prefix backend run test:e2e`.
The tests create and delete their own accounts and must never target production.
Backend CI provisions a disposable loopback-only PostgreSQL service and requires
this variable so identity tests cannot silently skip in CI.


## Administration and roles

Administration uses revocable server-side sessions. Send the session cookie automatically and include the CSRF token returned by `POST /api/auth/login` or `GET /api/auth/me` as `X-CSRF-Token` on POST/PATCH/DELETE requests, together with the configured Origin and `X-Requested-With: certification-hub` header.

- `USER`: standard account.
- `CONTENT_EDITOR`: certification and content-import/review/publication operations.
- `ADMIN`: all editor permissions plus global administration. The editor role is inherited effectively; it need not be separately assigned.
- Only ADMIN can grant/revoke CONTENT_EDITOR or ADMIN through `/api/admin/users/:userId/roles/:role`. The last ADMIN cannot be revoked.

### One-time first administrator bootstrap

1. Register a normal account and verify its email.
2. Stop public access or run this operation in a controlled deployment environment.
3. Set `BOOTSTRAP_ADMIN_EMAIL` to that exact verified account and `BOOTSTRAP_ADMIN_CONFIRM=YES`.
4. Run `cd backend && npm run admin:bootstrap` from an environment with the production `DATABASE_URL`.
5. Remove `BOOTSTRAP_ADMIN_CONFIRM` immediately. The command refuses to run unless explicitly enabled, refuses if an ADMIN already exists, and only promotes an existing ACTIVE, verified account.

There is no public bootstrap endpoint. Keep `DATABASE_URL` and bootstrap environment variables out of logs and source control. The legacy `ADMIN_DEV_TOKEN` no longer grants administrator access.
