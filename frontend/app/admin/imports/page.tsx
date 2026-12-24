import { AdminImportWorkspace } from "../../components/AdminImportWorkspace";

export const dynamic = "force-dynamic";

export default function AdminImportsPage() {
  const enabled = process.env.NODE_ENV === "development"
    && Buffer.byteLength(process.env.ADMIN_DEV_TOKEN ?? "") >= 32;

  return (
    <>
      <section className="admin-heading">
        <p className="eyebrow">Administration · Importation locale</p>
        <h1>Importer et publier des banques PDF</h1>
        <p>Les questions sont extraites sans IA, puis relues avant toute publication.</p>
      </section>
      {!enabled ? (
        <div className="notice notice-error" role="status">
          <h2>Interface locale indisponible</h2>
          <p>Configurez le jeton de développement local pour accéder à l’import. Les routes d’administration de production restent protégées.</p>
        </div>
      ) : <AdminImportWorkspace />}
    </>
  );
}
