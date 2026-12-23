export function CatalogueLoadingState(): React.ReactNode;
export function CatalogueEmptyState({ hasFilters }: { hasFilters: boolean }): React.ReactNode;
export function CatalogueErrorState({ message, retryHref }: { message: string; retryHref: string }): React.ReactNode;
