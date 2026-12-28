import { useI18n } from "../i18n";
import { useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { enUS, zhCN } from "react-day-picker/locale";
import { CalendarDays } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Calendar } from "./ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";

type DateFieldProps = {
  type: "date" | "datetime-local";
  name?: string;
  value?: string;
  defaultValue?: string;
  required?: boolean;
  min?: string;
  "aria-label"?: string;
  onValueChange?: (value: string) => void;
};

export function DateField({
  type,
  name,
  value,
  defaultValue = "",
  required,
  min,
  "aria-label": label,
  onValueChange,
}: DateFieldProps) {
  const { t: tr, locale } = useI18n();

  const trigger = useRef<HTMLButtonElement>(null);
  const [local, setLocal] = useState(defaultValue);
  const current = value ?? local;
  const timed = type === "datetime-local";
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState("");
  const [clock, setClock] = useState(["00", "00"]);
  const [invalid, setInvalid] = useState(false);
  const minimum = min ? parseISO(min.slice(0, 10)) : undefined;
  const selected = day ? parseISO(day) : undefined;
  const draft =
    day + "T" + clock.map((part) => part.padStart(2, "0")).join(":");
  const tooEarly = min && draft < min;
  const canApply = day && clock.every(Boolean) && !tooEarly;

  function toggle(next: boolean) {
    if (next) {
      setDay(current.slice(0, 10));
      setClock(
        current
          ? [current.slice(11, 13), current.slice(14, 16)]
          : format(new Date(), "HH:mm").split(":"),
      );
    }
    setOpen(next);
  }
  function commit(next: string) {
    setLocal(next);
    setInvalid(!next && !!required);
    setOpen(false);
    onValueChange?.(next);
  }

  return (
    <Popover open={open} onOpenChange={toggle}>
      <PopoverTrigger
        ref={trigger}
        type="button"
        aria-label={label}
        aria-invalid={invalid}
        className="mes-date w-fit justify-start! px-2! font-normal! aria-invalid:border-destructive! data-[state=open]:border-primary! data-[state=open]:ring-2 data-[state=open]:ring-primary/15 in-[label]:w-full in-[td]:w-full"
      >
        <CalendarDays className="size-4 text-muted-foreground" />
        <span className={current ? "truncate" : "truncate text-slate-400"}>
          {current
            ? current.replace("T", " ")
            : timed
              ? tr("选择日期时间")
              : tr("选择日期")}
        </span>
      </PopoverTrigger>
      {/* Keep constraint validation and FormData working without a native picker. */}
      <input
        type="text"
        aria-label={label ?? tr("日期")}
        tabIndex={-1}
        name={name}
        className="pointer-events-none absolute! size-px! min-h-0! border-0! p-0! opacity-0"
        required={required}
        value={current}
        onChange={() => {}}
        ref={(el) => {
          el?.setCustomValidity(
            current && min && current < min
              ? tr("日期不能早于 ") + min.replace("T", " ")
              : "",
          );
        }}
        onInvalid={() => setInvalid(true)}
        onFocus={() => trigger.current?.focus()}
      />
      <PopoverContent
        container={
          trigger.current?.closest<HTMLElement>(":fullscreen") ?? undefined
        }
        align="start"
        collisionPadding={8}
        className="max-h-(--radix-popover-content-available-height) w-fit overflow-y-auto p-0"
        onClick={(event) => event.stopPropagation()}
      >
        <Calendar
          mode="single"
          locale={locale === "en-US" ? enUS : zhCN}
          selected={selected}
          defaultMonth={
            selected ?? (minimum && minimum > new Date() ? minimum : undefined)
          }
          disabled={minimum ? { before: minimum } : undefined}
          onSelect={(_, date) => {
            const next = format(date, "yyyy-MM-dd");
            if (timed) setDay(next);
            else commit(next);
          }}
        />
        {timed && (
          <div className="flex items-center justify-between border-t px-3 py-2">
            <span className="text-sm text-muted-foreground">{tr("时间")}</span>
            <div className="flex items-center gap-2">
              {[tr("小时"), tr("分钟")].map((part, i) => (
                <span key={i} className="flex items-center gap-2">
                  {i === 1 && ":"}
                  <Input
                    aria-label={part}
                    inputMode="numeric"
                    maxLength={2}
                    className="h-8 w-11 px-1 text-center"
                    value={clock[i]}
                    onFocus={(e) => e.target.select()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (canApply) commit(draft);
                      }
                    }}
                    onChange={(e) => {
                      const next = e.target.value;
                      if (
                        /^\d{0,2}$/.test(next) &&
                        Number(next) < (i ? 60 : 24)
                      )
                        setClock(clock.map((v, j) => (j === i ? next : v)));
                    }}
                    onBlur={() =>
                      setClock(clock.map((v) => v.padStart(2, "0")))
                    }
                  />
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between border-t p-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => commit("")}
          >
            {tr("清空")}
          </Button>
          {timed ? (
            <Button
              type="button"
              size="sm"
              disabled={!canApply}
              onClick={() => commit(draft)}
            >
              {tr("确定")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={minimum && minimum > new Date()}
              onClick={() => commit(format(new Date(), "yyyy-MM-dd"))}
            >
              {tr("今天")}
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
