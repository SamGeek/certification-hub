# Certification Hub

Multi-certification platform for certification exam preparation.

## Repository layout

- `docs/`: product, UX, architecture and data-model specifications.
- `prisma/schema.prisma`: PostgreSQL data model.
- `backend/`: NestJS API (modular monolith).
- `frontend/`: Next.js App Router catalogue and administration shell.
- `compose.yaml`: local PostgreSQL service.

## Backend quick start

Requirements: Node.js 20.11+ (Node.js 22 recommended), npm and Docker Compose.

1. Start PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```

2. Configure the API:

   ```bash
   cd backend
   cp .env.example .env
   npm install
   ```

   For local development, set `DATABASE_URL` in `backend/.env` to:

   ```
   postgresql://postgres:postgres@localhost:5432/certification_hub?schema=public
   ```

3. Apply the committed migrations and generate Prisma Client:

   ```bash
   npm run prisma:validate
   npm run prisma:migrate:deploy
   npm run prisma:generate
   ```

4. Start the API:

   ```bash
   npm run start:dev
   ```

The development API listens on `127.0.0.1`. To use the PDF import workflow, install Poppler (`pdfinfo`, `pdftotext`, `pdftoppm`) and Tesseract with English and French language data. On Debian or Ubuntu:

```bash
sudo apt-get install poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-fra
```

Check `tesseract --list-langs` lists both `eng` and `fra`; if not, install the missing packages and check `TESSDATA_PREFIX`. The production Docker image does not run the local import worker; a separate development environment must install these tools and language packs.

Set `ADMIN_DEV_OPERATOR_EMAIL` in `backend/.env` to a dedicated local operator address. Generate a random token with `openssl rand -hex 32`, then put the same value in `ADMIN_DEV_TOKEN` in both `backend/.env` and `frontend/.env.local`. Keep these ignored environment files private and never commit the token. The backend provisions this operator and its ADMIN role from server-side configuration; the browser never receives the token or supplies an identity or role. The API creates private storage under `~/.certification-hub/private-imports` by default; an optional `IMPORT_STORAGE_DIR` must be an absolute path.

Start the frontend on localhost:

```bash
cd frontend
npm ci
cp .env.example .env.local
```

Set `ADMIN_DEV_TOKEN` in `.env.local` to the same locally generated token and keep `ADMIN_API_BASE_URL=http://127.0.0.1:3000`. Then run `npm run dev`; the development script binds the interface to `127.0.0.1`. The admin import proxy only operates in development, accepts loopback hosts, and only forwards to a loopback API. The API guard returns 403 outside development or without the configured token; no admin bypass is enabled in production.

The worker processes queued PDFs asynchronously in the API process. Poppler extracts selectable text per page; Tesseract English and French OCR is used only when a page has no meaningful selectable text. Numbered questions and labeled choices/answer keys are parsed deterministically. Unrecognized layouts and OCR pages require review against the retained page transcript; manual corrections must faithfully reflect the source and must not generate or complete content. Uploads accept up to five PDFs per batch, at most 50 MiB each and 1,000 pages each. Duplicate PDFs within a package are rejected. Failed jobs can be retried idempotently; interrupted jobs are requeued safely. Manual additions are tied to an exact source PDF page and use a persisted idempotency key. Publication requires every file to finish and the batch to be explicitly validated; accepted questions need source wording, at least two choices, and a supplied correct answer.

API endpoints:
- `GET http://localhost:3000/api/health` — liveness.
- `GET http://localhost:3000/api/health/ready` — readiness including PostgreSQL.
- Protected local development import endpoints are under `/api/admin/imports`; source PDFs and extracted question banks are not exposed by public catalogue endpoints.

## Frontend quick start

With the API running, configure and start the frontend in another terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Set `NEXT_PUBLIC_API_BASE_URL` in `frontend/.env.local` to the API base URL (locally, `http://localhost:3000`). Frontend scripts, routes, API contract, and local import setup are documented in [`frontend/README.md`](frontend/README.md).

Deployments use `prisma migrate deploy`, never `migrate dev`.

## Current implementation status

The backend foundation is scaffolded: NestJS bootstrap, configuration, validation, security headers, CORS, Prisma service/module, PostgreSQL local service and health endpoints. Product modules and business endpoints are implemented incrementally from the approved specifications.
