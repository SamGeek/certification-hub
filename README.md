# Certification Hub

Multi-certification platform for certification exam preparation.

## Repository layout

- `docs/`: product, UX, architecture and data-model specifications.
- `prisma/schema.prisma`: PostgreSQL data model.
- `backend/`: NestJS API (modular monolith).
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

3. Validate/generate Prisma Client and create the initial local migration:

   ```bash
   npm run prisma:format
   npm run prisma:validate
   npm run prisma:migrate:dev -- --name init
   npm run prisma:generate
   ```

4. Start the API:

   ```bash
   npm run start:dev
   ```

API endpoints:
- `GET http://localhost:3000/api/health` — liveness.
- `GET http://localhost:3000/api/health/ready` — readiness including PostgreSQL.

The initial migration generated under `prisma/migrations/` must be committed after reviewing its SQL. Deployments use `prisma migrate deploy`, never `migrate dev`.

## Current implementation status

The backend foundation is scaffolded: NestJS bootstrap, configuration, validation, security headers, CORS, Prisma service/module, PostgreSQL local service and health endpoints. Product modules and business endpoints are implemented incrementally from the approved specifications.
