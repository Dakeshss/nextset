export const metadata = { title: "Privacy - NextSet" };

export default function Privacy() {
  return (
    <div className="narrow">
      <h1 style={{ fontSize: "2rem" }}>Privacy</h1>
      <p className="muted">Last updated 28 December 2026.</p>
      <h3>What NextSet can access</h3>
      <p>
        When you connect, Hevy shows the permissions NextSet asks for: reading workouts and exercise history, reading and editing routines, and reading exercise details (name, equipment, muscle group). Hevy also shares your username and profile picture with every app.
      </p>
      <h3>What is stored</h3>
      <ul>
        <li>Your Hevy user ID, username and profile picture link.</li>
        <li>The access tokens for your Hevy connection, encrypted with AES-256-GCM.</li>
        <li>Your settings: units, which routines are managed, each exercise&apos;s rule, and the weights you enter or log for each exercise (so NextSet knows what your equipment can load).</li>
        <li>A history of NextSet&apos;s own changes, and a copy of each routine just before it was changed, so changes can be undone.</li>
        <li>When your last workout was, so NextSet knows if you&apos;ve had time off.</li>
        <li>Basic exercise details (name, equipment, muscle group) to pick sensible weight increments.</li>
      </ul>
      <p>Workouts themselves are read when you save them and are not kept, apart from the sets shown in the change history.</p>
      <h3>What is never done</h3>
      <ul>
        <li>Your data is never sold or shared with anyone.</li>
        <li>Your data is never used to train AI models. NextSet uses fixed rules, not AI.</li>
        <li>No ads and no third-party tracking.</li>
      </ul>
      <h3>Where it lives</h3>
      <p>Data is stored with Netlify (Netlify Blobs), which hosts the app, on servers in the United States (Ohio).</p>
      <h3>Deleting your data</h3>
      <p>
        &quot;Delete all my data&quot; on the dashboard removes everything above immediately. To also remove NextSet&apos;s access, disconnect it in your Hevy account settings.
      </p>
      <h3>Contact</h3>
      <p>
        Open an issue at <a href="https://github.com/Dakeshss/nextset/issues">github.com/Dakeshss/nextset/issues</a>.
      </p>
    </div>
  );
}
