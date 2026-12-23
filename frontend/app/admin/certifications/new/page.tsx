import Link from "next/link";

export default function NewCertificationPage() {
  return (
    <>
      <Link className="detail-back" href="/admin/certifications">← Retour à l’administration</Link>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Catalogue</p>
        <h1>Nouvelle certification</h1>
        <div className="notice notice-error" role="status">
          <h2>Formulaire non opérationnel (403)</h2>
          <p>Le serveur refuse les mutations d’administration jusqu’à l’implémentation de l’identité et du contrôle des rôles. Ce formulaire est désactivé et ne peut pas être envoyé.</p>
          <p>L’API ne fournit pas de lecture des providers. Aucun provider fictif n’est proposé.</p>
        </div>
        <form className="disabled-form" aria-label="Formulaire désactivé de certification">
          <label>Provider <input disabled placeholder="Lecture des providers non disponible" /></label>
          <label>Code <input disabled /></label>
          <label>Nom <input disabled /></label>
          <label>Description <textarea disabled /></label>
          <label>Niveau <input disabled /></label>
          <label>Quota de questions gratuit <input disabled type="number" min="0" /></label>
          <label>Prix complet (unités mineures) <input disabled inputMode="numeric" /></label>
          <label>Devise <input disabled maxLength={3} /></label>
          <button type="button" disabled>Enregistrement indisponible</button>
        </form>
      </section>
    </>
  );
}
