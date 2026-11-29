"use client";

import { cn } from "@/lib/utils";

interface ToggleProps {
  /** Whether the switch is on. */
  on: boolean;
  /** Called with the value the switch should take next. */
  onChange: (next: boolean) => void;
  /** The name of the setting, read out by screen readers. */
  label: string;
  /** Shown under the label. */
  description?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * The switch used by the settings page.
 *
 * It carries the `switch` role and the `checked` state, so a screen reader
 * announces it as on or off rather than as a plain button.
 */
export function Toggle({ on, onChange, label, description, disabled, className }: ToggleProps) {
  return (
    <div className={cn("flex items-start justify-between gap-4 py-2", className)}>
      <div className="min-w-0">
        <p className="text-sm font-medium text-[var(--text-primary)]">{label}</p>
        {description && (
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={cn(
          "relative w-11 h-6 rounded-full transition-colors flex-shrink-0 mt-0.5",
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[rgb(var(--a-600))]",
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
        )}
        style={{ backgroundColor: on ? "rgb(var(--a-800))" : "var(--border)" }}
      >
        <span
          className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all"
          style={{ left: on ? "1.5rem" : "0.125rem" }}
        />
      </button>
    </div>
  );
}

interface SelectProps {
  label: string;
  description?: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  className?: string;
}

/** A labelled drop-down with a line of explanation under the name. */
export function SettingSelect({
  label,
  description,
  value,
  onChange,
  options,
  disabled,
  className,
}: SelectProps) {
  return (
    <div className={cn("py-2", className)}>
      <label className="label">{label}</label>
      {description && (
        <p className="text-xs text-[var(--text-secondary)] mt-0.5 mb-2">{description}</p>
      )}
      <select
        className="input"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
