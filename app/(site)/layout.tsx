import Link from "next/link";
import ConnectButton from "../components/ConnectButton";
import Footer from "../components/Footer";
import { PlateMark } from "../components/Plate";
import TimeZone from "../components/TimeZone";

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TimeZone />
      <header className="top">
        <div className="wrap">
          <Link href="/" className="logo">
            <PlateMark /> NextSet
          </Link>
          <nav className="links">
            <Link href="/demo">Demo</Link>
            <ConnectButton className="btn primary small" />
          </nav>
        </div>
      </header>
      <main className="site">{children}</main>
      <Footer />
    </>
  );
}
