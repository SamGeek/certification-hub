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

2. In `frontend/.env.local`, set `ADMIN_API_BASE_URL=http://backend:3000` and `NEXT_PUBLIC_API_BASE_URL=http://localhost:3000`. Never commit either environment file.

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

The local import interface is available only in development and requires a verified, active account with the `CONTENT_EDITOR` or `ADMIN` role. Every operation is authorized by the backend using the HttpOnly session cookie; mutations also require the session-bound CSRF token and a trusted Origin. The same-origin frontend proxy forwards the session and CSRF headers only to the loopback backend or the fixed Docker Compose service. It does not create identities or grant roles.

The worker processes queued PDFs asynchronously in the API process. Poppler extracts selectable text per page; Tesseract English and French OCR is used only when a page has no meaningful selectable text. OCR is transcription only. Unrecognized layouts and OCR pages require review against the retained page transcript; manual corrections must faithfully reflect the source and must not generate or complete content. Uploads accept up to five PDFs per batch, at most 50 MiB each and 1,000 pages each. Publication requires every file to finish and the batch to be explicitly validated.

## Running tests

Backend and frontend scripts are documented in their respective package manifests. CI runs lint, tests and production builds.

Deployments use `prisma migrate deploy`, never `migrate dev`.

### First administrator bootstrap

1. Register an account at [http://localhost:3001/register](http://localhost:3001/register), then use the verification link in `backend/.local-auth-mail`.
2. Build the backend, then run the one-time command with the exact email of that active, verified account:

   ```bash
   docker compose exec backend npm --prefix backend run build
   docker compose exec \
     -e BOOTSTRAP_ADMIN_CONFIRM=YES \
     -e BOOTSTRAP_ADMIN_EMAIL=admin@example.test \
     backend npm --prefix backend run admin:bootstrap
   ```

The command is closed unless `BOOTSTRAP_ADMIN_CONFIRM=YES` is explicitly supplied. It only promotes an existing active, verified account with a password, refuses if an ADMIN exists or bootstrap has ever completed, serializes concurrent attempts, and records an audit event. It has no HTTP endpoint. The confirmation flag is used only for this invocation; never persist it in an environment file or deployment configuration.

## Identity API

The backend exposes `POST /api/auth/register` (`email`, `displayName`, `password`),
`verify-email` (`token`), `resend-verification` (`email`), `login` (`email`,
`password`), `forgot-password` (`email`), `reset-password` (`token`, `password`),
and `logout`; `GET /api/auth/me` returns the current profile and, for a valid session, the CSRF token needed after a reload. Passwords must be
12–128 characters. Registration, resend and forgot return the same generic
response whether an account is eligible or not. Public input cannot set roles,
status or verification. Verification links expire after 24 hours; reset links
expire after one hour. New links replace previous links of the same kind.

All POSTs require an exact `Origin` in `CORS_ORIGINS` and the header
`X-Requested-With: certification-hub`. Login returns `csrfToken` and sets
HttpOnly, SameSite=Lax cookies scoped to `/api` (Secure except in
development). Send credentials on requests. Logout and protected admin
mutations additionally require the `X-CSRF-Token` header; `/me` returns the
CSRF token for a valid session after a page reload. Cookies require a same-site
frontend and API; use HTTPS in production. `/me` returns effective `roles` and
`permissions`: all users get
`account:read`, CONTENT_EDITOR gets `content:edit`, and ADMIN inherits that
role and also gets `admin:access`. These describe identity, not a replacement
for server-side route authorization. Certification writes and import
operations require `CONTENT_EDITOR` (inherited by `ADMIN`); only `ADMIN` may
use `POST` or `DELETE /api/admin/users/:userId/roles/:role` to manage
`CONTENT_EDITOR` and `ADMIN` assignments. Public catalogue and health routes
remain public.

Set `AUTH_PUBLIC_URL` to the frontend's public HTTPS base URL and configure
`SMTP_URL` and `SMTP_FROM`. SMTP requires TLS (STARTTLS or SMTPS) with normal
certificate verification. Credentials belong in environment secrets, not
source control. In development only, `AUTH_MAIL_DIR` writes private local mail
files instead of using SMTP; these contain live tokens and must not be shared
or committed. Delete them after use. The links target `/verify-email` and
`/reset-password` on the frontend. The frontend sets a restrictive referrer
policy to protect tokens in these links.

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
