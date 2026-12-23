"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="notice notice-error" role="alert">
      <h1>Une erreur est survenue</h1>
      <p>La page n’a pas pu être affichée.</p>
      <button type="button" onClick={reset}>Réessayer</button>
    </div>
  );
}
