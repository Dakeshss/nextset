import { useId, type CSSProperties, type ReactNode } from "react";

/**
 * NextSet's mark and its main chart: a green weight plate. The rim has one
 * piece per set, and each piece fills as that set nears its target. A full
 * rim means the weight goes up. The same plate, small enough, is the green
 * dot NextSet puts beside a routine in Hevy.
 */
export type PlateTone = "go" | "left" | "right" | "wait" | "off";

const point = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (r: number, from: number, to: number) =>
  to - from >= 359.9
    ? `M${point(r, from)} A${r} ${r} 0 1 1 ${point(r, from + 180)} A${r} ${r} 0 1 1 ${point(r, from + 360)}`
    : `M${point(r, from)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(r, to)}`;

export default function Plate({ fills, value, unit, foot, tone = "go", label, className = "", style, spin }: { fills: number[]; value?: ReactNode; unit?: string; foot?: string; tone?: PlateTone; label: string; className?: string; style?: CSSProperties; spin?: "up" | "down" | "hold" | null }) {
  const id = useId();
  const n = Math.max(1, fills.length);
  const big = value != null;
  const gap = n === 1 ? 0 : big ? 9 : 20;
  const span = 360 / n;
  const rim = big ? { r: 91, w: 11 } : { r: 86, w: 22 };
  const chars = typeof value === "string" || typeof value === "number" ? String(value).length : 4;
  return (
    <svg viewBox="0 0 200 200" className={`plate tone-${tone} ${big ? "plate-big" : "plate-mini"} ${className}`} style={style} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      <g className={spin ? `spin-${spin}` : undefined} style={{ transformOrigin: "100px 100px" }}>
        <circle cx="100" cy="100" r={big ? 80 : 66} className="plate-body" />
        {big && (
          <>
            <circle cx="100" cy="100" r="76" className="plate-groove" />
            <circle cx="100" cy="100" r="50" className="plate-groove" />
            <path id={`${id}t`} d={arc(57.5, -88, 88)} fill="none" />
            <path id={`${id}b`} d={`M${point(68.5, 262)} A68.5 68.5 0 0 0 ${point(68.5, 98)}`} fill="none" />
            <text className="plate-text">
              <textPath href={`#${id}t`} startOffset="50%" textAnchor="middle">
                NextSet
              </textPath>
            </text>
            {foot && (
              <text className="plate-text plate-foot">
                <textPath href={`#${id}b`} startOffset="50%" textAnchor="middle">
                  {foot}
                </textPath>
              </text>
            )}
          </>
        )}
      </g>
      <circle cx="100" cy="100" r={big ? 46 : 20} className="plate-hub" />
      {fills.map((f, i) => {
        const d = arc(rim.r, i * span + gap / 2, (i + 1) * span - gap / 2);
        const pct = Math.max(0, Math.min(1, f)) * 100;
        return (
          <g key={i} fill="none" strokeWidth={rim.w}>
            <path d={d} className="plate-track" />
            <path d={d} pathLength={100} className={`plate-fill ${pct >= 99.9 ? "full" : ""}`} strokeDasharray="100 100" strokeDashoffset={100 - pct} style={{ opacity: pct > 0 ? 1 : 0 }} />
          </g>
        );
      })}
      {big && (
        <>
          <text x="100" y={unit ? 106 : 111} textAnchor="middle" className="plate-value" fontSize={chars > 5 ? 22 : chars > 4 ? 26 : chars > 3 ? 31 : 37}>
            {value}
          </text>
          {unit && (
            <text x="100" y="125" textAnchor="middle" className="plate-unit">
              {unit}
            </text>
          )}
        </>
      )}
    </svg>
  );
}

/** The logo: the plate as a mark, with the arrow every full rim earns. */
export function PlateMark({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" className="mark">
      <circle cx="32" cy="32" r="32" fill="var(--go)" />
      <circle cx="32" cy="32" r="25.5" fill="none" stroke="var(--ink)" strokeOpacity=".28" strokeWidth="2.5" />
      <path d="M32 14.5 L46.5 31 H38 V49 H26 V31 H17.5 Z" fill="var(--ink)" />
    </svg>
  );
}
