import { gainLabel, levelGain } from "./mixer";

type LevelFaderProps = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  format?: (gain: number) => string;
};

export function LevelFader({
  label,
  value,
  onChange,
  disabled,
  format = gainLabel,
}: LevelFaderProps) {
  const level = format(levelGain(value / 100));
  return (
    <input
      type="range"
      aria-label={label}
      aria-valuetext={level}
      title={label + " · " + level}
      disabled={disabled}
      value={value}
      onChange={(e) => onChange(e.target.valueAsNumber)}
    />
  );
}
