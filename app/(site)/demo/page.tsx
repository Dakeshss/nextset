import ConnectButton from "@/app/components/ConnectButton";
import DemoApp from "@/app/components/DemoApp";
import "../landing.css";

export const metadata = { title: "Try the whole app, NextSet", description: "The real NextSet app with a made-up lifter. No Hevy account needed." };

export default function Demo() {
  return (
    <>
      <DemoApp />
      <section className="wrap demo-end">
        <h2>Want this for your own routines?</h2>
        <div className="cta-row">
          <ConnectButton />
        </div>
      </section>
    </>
  );
}
