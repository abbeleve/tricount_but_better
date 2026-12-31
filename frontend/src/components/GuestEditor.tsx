import { useEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n";
import { Button, Field, Input } from "./ui";

/** The guest is local to this form. No invite, directory lookup or account. */
export function GuestEditor({ names, open, onOpen, onAdd, onRemove, canLimit, iPaid, payingGuest }: {
  names: string[];
  open: "guest" | "payer" | null;
  onOpen: (open: "guest" | "payer" | null) => void;
  onAdd: (name: string, onlyPayer: boolean, include: boolean) => void;
  onRemove: (name: string) => void;
  canLimit: boolean;
  iPaid: boolean;
  payingGuest: string | null;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const [payerOnly, setPayerOnly] = useState(false);
  const [include, setInclude] = useState(false);
  const isPayer = open === "payer";
  const panel = useRef<HTMLDivElement>(null);
  const trimmed = value.trim();
  const duplicate = names.some((name) => name.toLowerCase() === trimmed.toLowerCase());

  useEffect(() => {
    // Keep the add/cancel actions clear of the fixed expense footer.
    if (open) panel.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  function close() {
    setValue("");
    setPayerOnly(false);
    setInclude(false);
    onOpen(null);
  }
  function add() {
    if (!trimmed || duplicate) return;
    onAdd(trimmed, canLimit && payerOnly && !isPayer, !isPayer || include);
    close();
  }

  return <div className="flex flex-col gap-2">
    {names.length > 0 && <div>
      <h3 className="mb-1.5 text-[13px] font-medium text-body">{t("Guests")}</h3>
      <div className="flex flex-wrap gap-1.5">
        {names.map((name) => (
          <button key={name} type="button" aria-label={t("Remove guest {name}", { name })}
            className="inline-flex min-h-8 max-w-full items-center gap-2 rounded-full bg-surface-2 px-3 text-[13px] text-body hover:text-danger pointer-coarse:min-h-10"
            onClick={() => onRemove(name)}>
            <span className="truncate">{name}</span>
            {name === payingGuest && <span className="shrink-0 text-muted">· {t("payer")}</span>}
            <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        ))}
      </div>
    </div>}
    {open ? <div ref={panel} className="flex scroll-mt-20 scroll-mb-32 flex-col gap-3 rounded-control bg-surface-2 p-3">
      <Field label={t(isPayer ? "Guest who paid" : "Guest name")} error={duplicate ? t("This guest is already on the receipt.") : undefined}
        hint={t(isPayer
          ? "Each person will owe this guest their share. No account needed."
          : "This guest is only on this receipt. You can also select them under Who paid?")}>
        {(id) => <Input autoFocus id={id} autoComplete="off" maxLength={80}
          autoCapitalize="words" enterKeyHint="done" value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") { event.preventDefault(); add(); }
            if (event.key === "Escape") { event.preventDefault(); close(); }
          }} />}
      </Field>
      {isPayer ? <label className="flex cursor-pointer items-start gap-2 text-[13px] text-body">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ink" checked={include}
          onChange={(event) => setInclude(event.target.checked)} />
        {t("Include this guest in the split too")}
      </label> : canLimit && <label className="flex cursor-pointer items-start gap-2 text-[13px] text-body">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-ink" checked={payerOnly}
          onChange={(event) => setPayerOnly(event.target.checked)} />
        {t(iPaid ? "Split every line between just me and the guest" : "Split every line between just the payer and the guest")}
      </label>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={add} disabled={!trimmed || duplicate}>{t("Add")}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={close}>{t("Cancel")}</Button>
      </div>
    </div> : <Button type="button" size="sm" variant="secondary" className="self-start" onClick={() => onOpen("guest")}>
      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true">
        <circle cx="7.5" cy="6" r="3" /><path d="M2 16c0-2.7 2.5-4.5 5.5-4.5S13 13.3 13 16M16 5.5v5M13.5 8h5" />
      </svg>
      {t("Add guest")}
    </Button>}
  </div>;
}
