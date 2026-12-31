import Link from "next/link";
import AppNav from "../components/AppNav";
import Footer from "../components/Footer";
import { PlateMark } from "../components/Plate";
import TimeZone from "../components/TimeZone";
import { viewerTz } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="has-tabs">
      <TimeZone current={await viewerTz()} />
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
