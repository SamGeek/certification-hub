import type { PublicCertification } from "../../lib/api.mjs";

export function CatalogueResults({
  records,
  meta,
  page,
  query,
}: {
  records: PublicCertification[];
  meta: { page: number; limit: number; total: number; totalPages: number } | null;
  page: number;
  query: Record<string, string>;
}): React.ReactNode;
