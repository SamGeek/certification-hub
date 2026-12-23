export type PublicCertification = {
  id: string;
  code: string;
  slug: string;
  name: string;
  description: string | null;
  level: string | null;
  freeQuestionQuota: number;
  completePriceMinor: string | null;
  currency: string | null;
  availabilityMode: string;
  publishedAt: string | null;
  provider: { code: string; name: string };
};

export type CatalogueResult = {
  data: PublicCertification[];
  meta: { page: number; limit: number; total: number; totalPages: number };
};

export class ApiError extends Error {
  status: number | null;
}

export function searchCertifications(params?: Record<string, string | number | undefined>): Promise<CatalogueResult>;
export function getCertification(slug: string): Promise<PublicCertification>;
export function submitAdminMutation(path: string, method: string, body: unknown): Promise<unknown>;
