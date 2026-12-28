import { useId, useRef, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "./i18n";
import { reorder } from "./productMatrix";

type ValueField<T> = { label: string; value?: T; change: (value: T) => void };
export function Text({
  label,
  value,
  change,
  hint,
  decimal,
  options,
  markdown,
  multiline,
}: ValueField<string> & {
  hint?: string;
  decimal?: boolean;
  options?: string[];
  markdown?: boolean;
  multiline?: boolean;
}) {
  const id = useId();
  const { t } = useI18n();
  const area = useRef<HTMLTextAreaElement>(null);
  const props = {
    id,
    value: value ?? "",
    onChange: (e: { target: { value: string } }) => change(e.target.value),
    placeholder: hint,
  };
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t(label)}</FieldLabel>
      {markdown && (
        <div className="edit-actions">
          {[
            ["Bold", "**", "**"],
            ["List", "\n- ", ""],
            ["Image", "\n![", "](https://)\n"],
            ["Table", "\n| A | B |\n| --- | --- |\n| ", " |  |\n"],
          ].map(([name, start, end]) => (
            <Button
              key={name}
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const box = area.current!;
                const { selectionStart: a, selectionEnd: b, value: text } = box;
                change(
                  text.slice(0, a) +
                    start +
                    text.slice(a, b) +
                    end +
                    text.slice(b),
                );
                requestAnimationFrame(() => {
                  box.focus();
                  box.setSelectionRange(a + start.length, b + start.length);
                });
              }}
            >
              {t(name)}
            </Button>
          ))}
        </div>
      )}
      {markdown || multiline ? (
        <Textarea ref={area} {...props} />
      ) : (
        <Input
          {...props}
          inputMode={decimal ? "decimal" : undefined}
          list={options?.length ? id + "-items" : undefined}
        />
      )}
      {options?.length ? (
        <datalist id={id + "-items"}>
          {options.map((item) => (
            <option key={item} value={item} />
          ))}
        </datalist>
      ) : null}
    </Field>
  );
}

export function Choice<T extends string>({
  label,
  value,
  change,
  items,
  empty,
}: ValueField<T> & { items: [T, string][]; empty?: string }) {
  const { t } = useI18n();
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{t(label)}</FieldLabel>
      <NativeSelect
        id={id}
        value={value ?? ""}
        onChange={(e) => change(e.target.value as T)}
      >
        {empty && <NativeSelectOption value="">{t(empty)}</NativeSelectOption>}
        {items.map(([key, name]) => (
          <NativeSelectOption key={key} value={key}>
            {name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Field>
  );
}

export function Check({ label, value, change }: ValueField<boolean>) {
  const { t } = useI18n();
  return (
    <FieldLabel className="edit-check">
      <Checkbox checked={!!value} onCheckedChange={(v) => change(v === true)} />
      {t(label)}
    </FieldLabel>
  );
}

export function Repeat<T>({
  rows = [],
  empty,
  add,
  change,
  children,
  ordered,
  canRemove = () => true,
}: {
  rows?: T[];
  empty?: NoInfer<T>;
  add?: string;
  change: (items: T[]) => void;
  children: (row: T, update: (value: T) => void, index: number) => ReactNode;
  ordered?: boolean;
  canRemove?: (item: T) => boolean;
}) {
  const { t } = useI18n();
  return (
    <div className="product-fields">
      {rows.map((row, i) => (
        <div className="edit-row" key={i}>
          <div className="product-fields">
            {children(
              row,
              (value) =>
                change(rows.map((item, index) => (index === i ? value : item))),
              i,
            )}
          </div>
          <div className="edit-actions">
            {ordered && rows.length > 1 && (
              <>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={!i}
                  aria-label={t("Move up")}
                  onClick={() => change(reorder(rows, i, i - 1))}
                >
                  <ArrowUp />
                </Button>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  disabled={i === rows.length - 1}
                  aria-label={t("Move down")}
                  onClick={() => change(reorder(rows, i, i + 1))}
                >
                  <ArrowDown />
                </Button>
              </>
            )}
            {canRemove(row) && (
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t("Remove")}
                onClick={() => change(rows.filter((_, index) => index !== i))}
              >
                <Trash2 />
              </Button>
            )}
          </div>
        </div>
      ))}
      {empty !== undefined && add && (
        <Button
          type="button"
          variant="outline"
          onClick={() => change([...rows, empty])}
        >
          {t(add)}
        </Button>
      )}
    </div>
  );
}
