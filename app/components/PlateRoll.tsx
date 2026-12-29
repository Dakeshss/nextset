import type { ComponentProps } from "react";
import Plate from "./Plate";
import Counter from "./react-bits/Counter";

/** A big plate whose weight rolls over digit by digit when it changes. `turn` replays the plate's own spin. */
export default function PlateRoll({ value, turn, ...plate }: Omit<ComponentProps<typeof Plate>, "value"> & { value: number; turn?: string | number }) {
  const long = String(value).length;
  return (
    <div className="plate-roll">
      <Plate key={turn} {...plate} value="" />
      <span className="plate-number" style={{ fontSize: `${long > 4 ? 13 : long > 3 ? 15.5 : 18.5}cqw` }} aria-hidden="true">
        <Counter value={value} fontSize="1em" fontWeight={640} bounce={0} duration={0.6} intro={false} motionBlur={false} format={{ maximumFractionDigits: 2 }} />
      </span>
    </div>
  );
}
