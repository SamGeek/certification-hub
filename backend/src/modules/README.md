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

The certifications module exposes only published catalogue metadata. Its administrative write routes remain fail-closed until server-side Identity/RBAC is integrated, and do not expose question banks or entitlements.
