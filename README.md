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
