import type { ReactNode } from "react";
import type { RoutineSet } from "@/lib/types";

const kg = (v: number | null | undefined) => `${Number((v ?? 0).toFixed(2))}`;
export const repsOf = (s: RoutineSet) => (s.rep_range ? `${s.rep_range.start}-${s.rep_range.end}` : String(s.reps ?? ""));

/** An exercise as it looks in a Hevy routine. Drawn in neutral greys: whatever is green in it came from NextSet. */
export default function HevyCard({ name, sets, before, note, typed, children }: { name: string; sets: RoutineSet[]; before?: RoutineSet[] | null; note?: string | null; typed?: string | null; children?: ReactNode }) {
  let n = 0;
  return (
    <div className="hevy">
      <div className="hevy-name">{name}</div>
      {typed && <div className="hevy-typed">{typed}</div>}
      <div className="note" aria-live="polite">
        {note ?? "Save the workout and NextSet's note appears here."}
      </div>
      <table>
        <thead>
          <tr>
            <th>Set</th>
            <th>kg</th>
            <th>Reps</th>
          </tr>
        </thead>
        <tbody>
          {sets.map((s, i) => {
            const was = before?.[i];
            const moved = !!was && was.weight_kg !== s.weight_kg;
            return (
              <tr key={`${i}:${s.weight_kg}`}>
                <td>{s.type === "warmup" ? "W" : ++n}</td>
                <td>
                  {moved && <span className="was">{kg(was!.weight_kg)}</span>}
                  <b className={moved ? "now" : ""}>{kg(s.weight_kg)}</b>
                </td>
                <td>{repsOf(s)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {children}
    </div>
  );
}
