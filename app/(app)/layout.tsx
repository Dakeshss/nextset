import Link from "next/link";
import AppNav from "../components/AppNav";
import Footer from "../components/Footer";
import { PlateMark } from "../components/Plate";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="has-tabs">
      <header className="top">
        <div className="wrap">
          <Link href="/dashboard" prefetch={false} className="logo">
            <PlateMark /> NextSet
          </Link>
          <AppNav />
        </div>
      </header>
      <main>
        <div className="wrap">{children}</div>
      </main>
      <Footer />
      <AppNav tabs />
    </div>
  );
}
