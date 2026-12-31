export const metadata = { title: "Privacy, NextSet" };

export default function Privacy() {
  return (
    <div className="narrow prose" style={{ padding: "36px 18px 40px" }}>
      <h1>Privacy</h1>
      <p className="muted">Last updated 31 December 2026.</p>
      <h2>What NextSet can access</h2>
      <p>
        When you connect, Hevy shows the permissions NextSet asks for: reading workouts and exercise history, reading and editing routines, and reading exercise details (name, equipment, muscle group). Hevy also shares your username and profile picture with every app.
      </p>
      <h2>What is stored</h2>
      <ul>
        <li>Your Hevy user ID, username and profile picture link.</li>
        <li>The access tokens for your Hevy connection, encrypted with AES-256-GCM.</li>
        <li>Your settings: units, which routines are managed, each exercise&apos;s rule, and the weights you enter or log for each exercise (so NextSet knows what your equipment can load).</li>
        <li>A history of NextSet&apos;s own changes, and a copy of each routine just before it was changed, so changes can be undone.</li>
        <li>For My lifts: the exercises, weights and reps from your last 60 workouts, when you did them, and the rep range for each lift.</li>
        <li>The notes that are part of your routines, so NextSet can tell them apart from something new you type during a workout.</li>
        <li>When your last workout was, so NextSet knows if you&apos;ve had time off.</li>
        <li>On your own device: a cookie that keeps you signed in, and one with your time zone, so dates are right.</li>
        <li>Basic exercise details (name, equipment, muscle group) to pick sensible weight increments.</li>
      </ul>
      <p>The rest of a workout isn&apos;t kept: not its title, photos, description or notes. NextSet looks in the notes you type on an exercise and in the workout&apos;s description for words like “hurt” or “deload”, acts on the one it finds, and keeps only which one it was, with a short code that shows if the same note comes up again.</p>
      <p>If you photograph a weight stack, the photo is read on your own phone. It is never uploaded or saved, and only the weights you confirm are kept.</p>
      <h2>What is never done</h2>
      <ul>
        <li>Your data is never sold or shared with anyone.</li>
        <li>Your data is never used to train AI models. NextSet picks your weights with fixed rules, not AI. The one model it uses reads the numbers in a weight stack photo, and it runs on your phone.</li>
        <li>No ads and no third-party tracking.</li>
      </ul>
      <h2>Where it lives</h2>
      <p>Data is stored with Netlify (Netlify Blobs), which hosts the app, on servers in the United States (Ohio).</p>
      <h2>Getting a copy, or deleting it</h2>
      <p>“Download my data” in Settings gives you everything above as a file, apart from the access tokens.</p>
      <p>
        “Delete all my data” in Settings removes everything above immediately. To also remove NextSet&apos;s access, disconnect it in your Hevy account settings.
      </p>
      <h2>Contact</h2>
      <p>
        Open an issue at <a href="https://github.com/Dakeshss/nextset/issues">github.com/Dakeshss/nextset/issues</a>.
      </p>
    </div>
  );
}
