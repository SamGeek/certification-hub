# Backend module boundaries

The API is a NestJS modular monolith. Add domain modules under this directory as the product is implemented.

Planned MVP modules:
- identity
- certifications
- content-packages
- dump-imports
- dump-questions
- catalog-access
- orders
- payments
- practice
- exams
- pdf-exports
- notifications
- admin

Keep controllers thin, put business rules in providers/services, and use Prisma only from the backend. Do not expose Prisma models directly as public API contracts. Add DTO validation to every write endpoint.

The first scaffold intentionally contains only Prisma infrastructure and health checks; domain endpoints should be added with their authorization and tests rather than as placeholder CRUD routes.
