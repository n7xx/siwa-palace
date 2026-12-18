import { useMemo, useRef, useState } from "react";
import * as Flags from "country-flag-icons/react/3x2";
import { Check, ChevronsUpDown, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from "@/components/ui/command";
import { countryOptions, matchCountry, searchCountries } from "@/lib/countries";
import { useI18n } from "@/lib/i18n";
import { intlLocale } from "@/lib/locales";
import { useGuestCopy } from "@/lib/guest-copy";

export function CountryFlag({ code }: { code: string }) {
  const Flag = Flags[code as keyof typeof Flags];
  return Flag ? (
    <Flag aria-hidden className="h-4 w-6 shrink-0 rounded-sm object-cover" />
  ) : (
    <Globe aria-hidden className="size-4" />
  );
}

export function CountryPicker({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useI18n();
  const ac = useGuestCopy();
  const options = useMemo(() => countryOptions(intlLocale(lang)), [lang]);
  const selected = matchCountry(value, options);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const matches = searchCountries(search, options);
  return (
    <Popover
      open={open}
      onOpenChange={(state) => {
        setOpen(state);
        if (state) setSearch("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          ref={trigger}
          id={id}
          type="button"
          variant="outline"
          aria-label={ac("country")}
          className="mt-2 h-12 w-full min-w-0 justify-between gap-3 border-input/70 bg-card px-3.5 text-start text-base font-normal shadow-none"
        >
          <span className="flex min-w-0 items-center gap-3">
            {selected ? (
              <CountryFlag code={selected.code} />
            ) : (
              <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{selected?.name || value || ac("chooseCountry")}</span>
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        className="w-[var(--radix-popover-trigger-width)] min-w-64 max-w-[calc(100vw-24px)] p-0"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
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
            {matches.map((country) => (
              <CommandItem
                key={country.code}
                value={country.code}
                onSelect={() => {
                  onChange(country.code);
                  setOpen(false);
                }}
                className="min-h-11 gap-3 px-3 py-2"
              >
                <CountryFlag code={country.code} />
                <span className="min-w-0 flex-1 whitespace-normal">{country.name}</span>
                {selected?.code === country.code && (
                  <Check aria-hidden className="size-4 text-primary" />
                )}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
