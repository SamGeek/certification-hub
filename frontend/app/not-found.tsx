import Link from "next/link";

export default function NotFound() {
  return (
    <div className="notice">
      <p className="eyebrow">Erreur 404</p>
      <h1>Certification introuvable</h1>
      <p>Cette certification n’existe pas ou n’est pas publiée.</p>
      <Link className="button button-secondary" href="/">Retour au catalogue</Link>
    </div>
  );
}
