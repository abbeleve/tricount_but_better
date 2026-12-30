import type { ReactNode } from "react";
import { useI18n } from "../lib/i18n";
import { SPENDING_PERIODS, type SpendingPeriod } from "../lib/spending";
import { Select, cx } from "./ui";

/** A row of mutually exclusive choices, one pressed. */
export function Segmented<T extends string>({ value, options, onChange, label, compact = false }: {
  value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string;
  compact?: boolean;
}) {
  return <div role="group" aria-label={label} className={cx("inline-flex flex-wrap rounded-segment bg-surface-2 p-1", compact && "max-sm:grow")}>
    {options.map((option) => <button key={option.value} type="button" aria-pressed={value === option.value}
      onClick={() => onChange(option.value)} className={cx("rounded-segment-option py-2 text-[13px] transition-colors",
        compact ? "grow px-1 sm:px-3" : "px-3",
        value === option.value ? "bg-raised font-medium text-body shadow-raised" : "text-muted hover:text-body")}>
      {option.label}
    </button>)}
  </div>;
}

const LABELS = { week: "Week", month: "Month", year: "Year" };

export function PeriodPicker({ value, onChange, label, compact = false }: {
  value: SpendingPeriod; onChange: (value: SpendingPeriod) => void; label: string; compact?: boolean;
}) {
  const { t } = useI18n();
  const options = SPENDING_PERIODS.map((period) => ({ value: period, label: t(LABELS[period]) }));
  const picker = <Segmented value={value} onChange={onChange} label={label} options={options} />;
  if (!compact) return picker;
  return <>
    <div className="hidden sm:block">{picker}</div>
    <div className="w-24 sm:hidden">
      <Select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as SpendingPeriod)}
        className="ps-2 pe-7">
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Select>
    </div>
  </>;
}
