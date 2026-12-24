import type { Metadata } from "next";
import Link from "next/link";
import { SessionControls } from "./components/SessionControls";
import "./globals.css";

export const metadata: Metadata = {
  title: "Certification Hub",
  description: "Découvrez le catalogue des certifications.",
  referrer: "no-referrer",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>
        <a className="skip-link" href="#main">Aller au contenu</a>
        <header className="site-header">
          <Link className="brand" href="/">Certification Hub</Link>
          <nav aria-label="Navigation principale">
            <Link href="/">Catalogue</Link>
            <Link href="/login">Connexion</Link>
            <Link href="/admin/certifications">Administration</Link>
            <SessionControls />
          </nav>
        </header>
        <main id="main" className="container">{children}</main>
        <footer className="site-footer">
          <p>Certification Hub · Informations du catalogue fournies par l’API.</p>
        </footer>
      </body>
    </html>
  );
}
