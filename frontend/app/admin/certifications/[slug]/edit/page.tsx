import Link from "next/link";
import { CertificationEdit } from "../../../../components/CertificationEdit";

export default async function EditCertificationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <>
      <Link className="detail-back" href="/admin/certifications">← Retour à l’administration</Link>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Catalogue</p>
        <h1>Modifier la certification</h1>
        <p>Les modifications ne changent pas le statut de publication.</p>
        <CertificationEdit slug={slug} />
      </section>
    </>
  );
}
