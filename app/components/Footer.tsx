import Link from "next/link";

export default function Footer() {
  return (
    <footer>
      <div className="wrap">
        NextSet is an independent project built on the Hevy API. It is not made or endorsed by Hevy. <Link href="/privacy">Privacy</Link>,{" "}
        <a href="https://github.com/Dakeshss/nextset" target="_blank" rel="noreferrer">
          source on GitHub
        </a>
        ,{" "}
        <a href="https://github.com/Dakeshss/nextset/issues" target="_blank" rel="noreferrer">
          feedback
        </a>
        .
      </div>
    </footer>
  );
}
