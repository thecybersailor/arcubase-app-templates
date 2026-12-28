"use client"

import { useState, type ComponentProps } from "react"
import { Select as SelectPrimitive } from "radix-ui"
import { Check, ChevronDown, ChevronUp } from "lucide-react"
import "./select.css"

const Select = SelectPrimitive.Root
const SelectValue = SelectPrimitive.Value

function SelectTrigger({ children, ...props }: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger {...props} data-slot="select-trigger" className="shop-select">
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown size={16} />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  children,
  container,
}: {
  children: React.ReactNode
  container?: HTMLElement | null
}) {
  return (
    <SelectPrimitive.Portal container={container}>
      <SelectPrimitive.Content
        data-slot="select-content"
        className="shop-options"
        position="popper"
        align="start"
        sideOffset={5}
        collisionPadding={12}
      >
        <SelectPrimitive.ScrollUpButton className="shop-scroll">
          <ChevronUp size={16} />
        </SelectPrimitive.ScrollUpButton>
        <SelectPrimitive.Viewport>{children}</SelectPrimitive.Viewport>
        <SelectPrimitive.ScrollDownButton className="shop-scroll">
          <ChevronDown size={16} />
        </SelectPrimitive.ScrollDownButton>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

export function SelectItem({ children, ...props }: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item {...props} data-slot="select-item" className="shop-option">
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator>
        <Check size={16} />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

type FieldProps = ComponentProps<typeof Select> & { "aria-label"?: string; placeholder?: string }
export function SelectField({ children, "aria-label": label, placeholder, ...props }: FieldProps) {
  // Portals inside a modal shopping bag must stay in the browser's top layer.
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  return (
    <Select {...props}>
      <SelectTrigger ref={setButton} aria-label={label}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent container={button?.closest("dialog")}>{children}</SelectContent>
    </Select>
  )
}
