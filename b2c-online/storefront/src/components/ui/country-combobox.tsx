"use client"

import { useState } from "react"
import { Command } from "cmdk"
import { Popover } from "radix-ui"
import { Check, ChevronDown, Search } from "lucide-react"
import type { Store } from "../../store"
import "./select.css"

type Props = {
  options: { code: string; label: string }[]
  value: string
  onValueChange: (value: string) => void
  t: Store["t"]
  name: string
}
export function CountryCombobox({ options, value, onValueChange, t, name }: Props) {
  const [open, setOpen] = useState(false)
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  const selected = options.find((item) => item.code === value)
  const label = t("Country / Region", "国家或地区")
  const search = t("Search country or region", "搜索国家或地区")
  return (
    <Popover.Root open={open} onOpenChange={setOpen} modal>
      <input type="hidden" name={name} value={value} autoComplete="country" />
      <Popover.Trigger asChild>
        <button
          className="shop-select"
          type="button"
          ref={setButton}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
        >
          <span>{selected?.label ?? t("Select country / region", "请选择国家或地区")}</span>
          <ChevronDown size={16} />
        </button>
      </Popover.Trigger>
      <Popover.Portal container={button?.closest("dialog")}>
        <Popover.Content
          data-slot="popover-content"
          className="shop-options shop-countries"
          align="start"
          sideOffset={5}
          collisionPadding={12}
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
        >
          <Command
            label={search}
            loop
            filter={(code, query, keywords) => {
              const text = query.trim().toLowerCase()
              return [code, ...(keywords ?? [])].some((word) => word.toLowerCase().includes(text)) ? 1 : 0
            }}
          >
            <div className="shop-query">
              <Search size={16} />
              <Command.Input placeholder={search} autoComplete="off" />
            </div>
            <Command.List>
              <Command.Empty>{t("No matches", "没有匹配的国家或地区")}</Command.Empty>
              {options.map(({ label, code }) => (
                <Command.Item
                  key={code}
                  value={code}
                  keywords={[label]}
                  className="shop-option"
                  onSelect={() => {
                    onValueChange(code)
                    setOpen(false)
                  }}
                >
                  <span>{label}</span>
                  {value === code && <Check size={16} />}
                </Command.Item>
              ))}
            </Command.List>
          </Command>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
