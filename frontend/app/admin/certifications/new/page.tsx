import Link from "next/link";
import { CertificationCreation } from "../../../components/CertificationCreation";

export default function NewCertificationPage() {
  return (
    <>
      <Link className="detail-back" href="/admin/certifications">← Retour à l’administration</Link>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Catalogue</p>
        <h1>Nouvelle certification</h1>
        <p>Cette opération nécessite une session ADMIN ou CONTENT_EDITOR.</p>
        <CertificationCreation />
      </section>
    </>
  );
}
