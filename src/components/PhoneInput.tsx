import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronsUpDown, Phone } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from "@/components/ui/command";
import { CountryFlag } from "@/components/CountryPicker";
import { countryOptions, searchCountries } from "@/lib/countries";
import { dialCode, joinPhone, splitPhone } from "@/lib/phone";
import { useI18n } from "@/lib/i18n";
import { intlLocale } from "@/lib/locales";
import { useGuestCopy } from "@/lib/guest-copy";

/** Phone field with a country dial-code picker. Follows `country` when it changes; guests may override. */
export function PhoneInput({
  id,
  value,
  onChange,
  country,
  className = "",
  invalid = false,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  country: string;
  className?: string;
  invalid?: boolean;
  describedBy?: string | undefined;
}) {
  const { lang } = useI18n();
  const ac = useGuestCopy();
  const options = useMemo(
    () => countryOptions(intlLocale(lang)).filter((o) => dialCode(o.code)),
    [lang],
  );
  const codes = useMemo(() => options.map((o) => o.code), [options]);
  const parsed = splitPhone(value, country || "EG", codes);
  const [dial, setDial] = useState(parsed.country);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const local = parsed.local;

  useEffect(() => {
    if (country && dialCode(country)) {
      setDial(country);
      if (local) onChange(joinPhone(country, local));
    }
  }, [country]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = searchCountries(search.replace(/^\+/, ""), options)
    .concat(
      /^\+?\d+$/.test(search)
        ? options.filter((o) => dialCode(o.code).startsWith(`+${search.replace(/^\+/, "")}`))
        : [],
    )
    .filter((o, i, all) => all.findIndex((x) => x.code === o.code) === i);

  return (
    <div className={`mt-2 flex h-12 overflow-hidden rounded-[inherit] ${className}`} dir="ltr">
      <Popover
        open={open}
        onOpenChange={(s) => {
          setOpen(s);
          if (s) setSearch("");
        }}
      >
        <PopoverTrigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label={ac("country")}
            className="guest-input public-form-field flex !h-12 !w-auto shrink-0 items-center gap-2 !rounded-e-none border-e-0 px-3"
          >
            <CountryFlag code={dial} />
            <span className="text-sm font-medium tabular-nums">{dialCode(dial)}</span>
            <ChevronsUpDown aria-hidden className="size-3.5 text-muted-foreground" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          collisionPadding={12}
          className="w-72 max-w-[calc(100vw-24px)] p-0"
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            trigger.current?.focus();
          }}
        >
          <Command shouldFilter={false}>
            <CommandInput
              type="search"
              autoComplete="off"
              enterKeyHint="search"
              aria-label={ac("searchCountry")}
              placeholder={ac("searchCountry")}
              value={search}
              onValueChange={setSearch}
              className="h-12"
            />
            <CommandList className="max-h-64 p-1">
              <CommandEmpty>{ac("noCountries")}</CommandEmpty>
              {matches.map((o) => (
                <CommandItem
                  key={o.code}
                  value={o.code}
                  onSelect={() => {
                    setDial(o.code);
                    onChange(joinPhone(o.code, local));
                    setOpen(false);
                  }}
                  className="min-h-11 gap-3 px-3 py-2"
                >
                  <CountryFlag code={o.code} />
                  <span className="min-w-0 flex-1 whitespace-normal">{o.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {dialCode(o.code)}
                  </span>
                  {dial === o.code && <Check aria-hidden className="size-4 text-primary" />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <div className="relative min-w-0 flex-1">
        <Phone
          aria-hidden
          className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
        />
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          value={local}
          maxLength={20}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          onChange={(e) => onChange(joinPhone(dial, e.target.value.replace(/[^\d\s\-()]/g, "")))}
          className="guest-input public-form-field !h-12 !rounded-s-none ps-11"
        />
      </div>
    </div>
  );
}
