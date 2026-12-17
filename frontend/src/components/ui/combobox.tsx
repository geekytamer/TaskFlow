'use client';

import { matchesSearch } from '@/lib/search-normalize';
import * as React from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export interface ComboboxOption {
  value: string;
  label: string;
  /** Optional extra text searched against (e.g. email, code) but not shown as the main label. */
  keywords?: string;
  /** Shown before the label, e.g. a photo. */
  icon?: React.ReactNode;
  /** Small grey text after the label, e.g. a price. */
  hint?: string;
}

interface ComboboxProps {
  options: ComboboxOption[];
  value?: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  className?: string;
  /** When set, renders a clear ("none") entry with this label that resolves to ''. */
  clearLabel?: string;
}

/**
 * A searchable single-select. Drop-in replacement for a long <Select> whose
 * options come from a list of records. Filters as you type.
 */
export function Combobox({
  options,
  value,
  onValueChange,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  emptyText = 'No results.',
  disabled,
  className,
  clearLabel,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn('w-full justify-between font-normal', !selected && 'text-muted-foreground', className)}
        >
          <span className="flex min-w-0 items-center gap-2">
            {selected?.icon}
            <span className="truncate">{selected ? selected.label : placeholder}</span>
          </span>
          <ChevronsUpDown className="ms-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command
          filter={(itemValue, search) => {
            const opt = options.find((o) => o.value.toLowerCase() === itemValue.toLowerCase());
            // Both names count and أحمد finds احمد (spec 2026-11-10-bilingual-names-design).
            return matchesSearch(search, opt?.label, opt?.keywords) ? 1 : 0;
          }}
        >
          <CommandInput placeholder={searchPlaceholder} />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {clearLabel !== undefined && (
                <CommandItem
                  value="__clear__"
                  onSelect={() => { onValueChange(''); setOpen(false); }}
                >
                  <Check className={cn('me-2 h-4 w-4', value ? 'opacity-0' : 'opacity-100')} />
                  <span className="text-muted-foreground">{clearLabel}</span>
                </CommandItem>
              )}
              {options.map((opt) => (
                <CommandItem
                  key={opt.value}
                  value={opt.value}
                  onSelect={() => { onValueChange(opt.value); setOpen(false); }}
                >
                  <Check className={cn('me-2 h-4 w-4', value === opt.value ? 'opacity-100' : 'opacity-0')} />
                  {opt.icon && <span className="me-2 shrink-0">{opt.icon}</span>}
                  <span className="truncate">{opt.label}</span>
                  {opt.hint && <span className="ms-auto ps-2 text-xs text-muted-foreground">{opt.hint}</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
