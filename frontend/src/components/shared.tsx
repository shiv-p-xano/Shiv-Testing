import { CreditCard } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { formatDuration } from "@/lib/api";

/** 16-digit card number, shown in groups of four. */
export function CardNumberField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>Card number</Label>
      <div className="relative">
        <CreditCard className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="cc-number"
          placeholder="1234 5678 9012 3456"
          className="pl-9 font-mono tracking-wider"
          value={value}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, "").slice(0, 16);
            onChange(digits.replace(/(\d{4})(?=\d)/g, "$1 "));
          }}
          required
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Demo payments: any 16 digits work, except 4000 0000 0000 0002, which is declined.
      </p>
    </div>
  );
}

export const cardDigits = (v: string) => v.replace(/\D/g, "");

const DURATIONS = [30, 60, 120, 180, 240, 480, 720, 1440];

/** Duration choices, capped at what the car park allows. */
export function DurationPicker({
  maxMinutes,
  value,
  onChange,
}: {
  maxMinutes: number;
  value: number;
  onChange: (m: number) => void;
}) {
  const options = DURATIONS.filter((m) => m <= maxMinutes);
  if (!options.includes(maxMinutes) && maxMinutes >= 30) options.push(maxMinutes);
  return (
    <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-label="How long">
      {options.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={cn(
            "rounded-md border px-2 py-2 text-sm font-medium transition-colors",
            value === m
              ? "border-primary bg-primary text-primary-foreground"
              : "border-input bg-background hover:bg-accent hover:text-accent-foreground",
          )}
        >
          {formatDuration(m)}
        </button>
      ))}
    </div>
  );
}

/** A number plate in the familiar yellow-on-black style. */
export function PlateBadge({ plate, className }: { plate: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border-2 border-foreground/80 bg-warning px-2 py-0.5 font-mono text-sm font-bold tracking-widest text-warning-foreground uppercase",
        className,
      )}
    >
      {plate}
    </span>
  );
}
