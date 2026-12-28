import { useI18n } from "../i18n";
import {
  Children,
  isValidElement,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Select,
  SelectContent,
  SelectTrigger,
  SelectValue,
  SelectItem,
} from "./ui/select";

type ChoiceProps = {
  value: string | number;
  disabled?: boolean;
  children: ReactNode;
};
export function Choice({ value, ...props }: ChoiceProps) {
  return <SelectItem value={String(value)} {...props} />;
}

type Props = {
  children: ReactNode;
  name?: string;
  "aria-label"?: string;
  value?: string | number;
  defaultValue?: string | number;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
};

export function SelectField({
  children,
  name,
  value,
  defaultValue,
  onValueChange,
  required,
  disabled,
  "aria-label": label,
}: Props) {
  const { t: tr } = useI18n();

  const resetKey = useId();
  const [local, setLocal] = useState(defaultValue);
  const items = Children.toArray(children).filter((child) =>
    isValidElement<ChoiceProps>(child),
  );
  const placeholder = items.find((item) => item.props.value === "");
  const selected = String(value ?? local ?? items[0]?.props.value ?? "");
  const current = items.find((item) => String(item.props.value) === selected);
  const [invalid, setInvalid] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <span
      className="contents"
      onInvalidCapture={(event) => {
        event.preventDefault();
        setInvalid(true);
        trigger.current?.focus();
      }}
    >
      <Select
        name={name}
        disabled={disabled}
        required={required}
        value={current ? selected : ""}
        onValueChange={(key) => {
          const next = key === resetKey ? "" : key;
          setInvalid(false);
          if (value === undefined) setLocal(next);
          onValueChange?.(next);
        }}
      >
        <SelectTrigger
          ref={trigger}
          name={name}
          aria-label={label}
          aria-invalid={invalid}
          className="mes-select"
        >
          <SelectValue
            placeholder={placeholder?.props.children ?? tr("请选择")}
          />
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          collisionPadding={8}
          className="mes-options"
        >
          {items.map((item) =>
            item === placeholder ? (
              required || item.props.disabled ? null : (
                <SelectItem key={resetKey} value={resetKey}>
                  {item.props.children}
                </SelectItem>
              )
            ) : (
              item
            ),
          )}
        </SelectContent>
      </Select>
    </span>
  );
}
