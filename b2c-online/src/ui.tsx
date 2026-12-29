import { usePendingAction } from "./feedback";
import { publicMediaUrl } from "./lib/media";
import { Badge as StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { FieldError, FieldSet } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  Table as DataTable,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useI18n } from "./i18n";
import {
  Children,
  isValidElement,
  cloneElement,
  type ComponentProps,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronUp,
  ChevronDown,
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Box,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import type {
  FunctionArgs,
  FunctionReference,
  FunctionReturnType,
} from "arcubase/server";
import type { Doc, TableNames } from "../arcubase/_generated/dataModel";
import { goBack, queryParam, setParam } from "./navigation";
export type { Doc };
export type Snapshot = {
  currentStaffId?: string;
  inbox?: Awaited<
    ReturnType<typeof import("../arcubase/notifications").inboxSnapshot>
  >;
  trackingQueue?: Awaited<
    ReturnType<typeof import("../arcubase/tracking").trackingSnapshot>
  >;
  integrations?: Awaited<
    ReturnType<typeof import("../arcubase/integrations").integrationsSnapshot>
  >;
  imports?: import("../arcubase/imports").ImportTask[];
  tagSystems?: Record<
    "products" | "orders" | "customers" | "tickets",
    { id: string; name: string; usageCount: number }[]
  >;
  audit?: {
    _id: string;
    actorId?: string;
    actorType: string;
    requestId?: string;
    targets: { targetType: string; targetId: string }[];
    summary: string;
    source: string;
    result: string;
    subjectId?: string;
    action: string;
    createdAt: number;
    details?: Record<string, unknown>;
  }[];
  gatewayCodes?: string[];
  availability?: { variantId: string; locationId: string; available: bigint }[];
  role: "manager" | "fulfillment";
} & {
  [K in Extract<
    TableNames,
    keyof FunctionReturnType<
      typeof import("../arcubase/_generated/api").api.admin.snapshot
    >
  >]: (Doc<K> &
    (K extends "products"
      ? {
          details?: { tags?: string[] } & NonNullable<
            Doc<"products">["details"]
          >;
        }
      : K extends "customers" | "orders" | "supportTickets"
        ? { tags?: string[] }
        : {}))[];
};
type Run = <M extends FunctionReference<"mutation">>(
  method: M,
  args: FunctionArgs<M>,
) => Promise<FunctionReturnType<M>>;
type ExecuteAction = <M extends FunctionReference<"action">>(
  method: M,
  args: FunctionArgs<M>,
) => Promise<FunctionReturnType<M>>;
export type Session = {
  query: <Q extends FunctionReference<"query">>(
    ref: Q,
    args: FunctionArgs<Q>,
  ) => Promise<FunctionReturnType<Q>>;
  data: Snapshot;
  run: Run;
  action: ExecuteAction;
  leave?: () => void;
};
export type Panel =
  | { view: "location" }
  | { view: "stock" | "customer" | "ticket"; id: string };
export type Context = Session & {
  open: (p: Panel | null) => void;
  money: (value: bigint, currencyCode?: string) => string;
};
export const decimal = (v: bigint) =>
  String(v / 100n) + "." + String(v % 100n).padStart(2, "0");
export function minor(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Use an amount with up to two decimal places.");
  const [n, c = ""] = s.split(".");
  return BigInt(n) * 100n + BigInt(c.padEnd(2, "0"));
}
export function Badge({ text, label }: { text: string; label?: string }) {
  const { t } = useI18n();
  return (
    <StatusBadge variant="secondary" className="badge" data-status={text}>
      {label ?? t(text).replace(/([a-z])([A-Z])/g, "$1 $2")}
    </StatusBadge>
  );
}
export function Photo({ product }: { product?: Doc<"products"> }) {
  const src = product?.details?.media?.[0]?.poster || product?.imageUrls[0];
  return src ? (
    <img className="photo" src={publicMediaUrl(src)} alt="" />
  ) : (
    <span className="photo">
      <Box />
    </span>
  );
}
export function Details({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        showCloseButton={false}
        onInteractOutside={(event) => event.preventDefault()}
        className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[490px]"
        onOpenAutoFocus={() => {
          if (document.activeElement instanceof HTMLElement)
            opener.current = document.activeElement;
        }}
        onCloseAutoFocus={(event) => {
          if (opener.current?.isConnected) {
            event.preventDefault();
            opener.current.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="flex-row items-center justify-between border-b px-5 py-3">
          <DialogTitle>{t(title)}</DialogTitle>
          <DialogClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("Close")}
            >
              <X />
            </Button>
          </DialogClose>
        </DialogHeader>
        <div className="dialog-body min-h-0 overflow-y-auto p-5">
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function Disclosure({
  label,
  children,
  className,
  ...props
}: ComponentProps<typeof Collapsible> & { label: ReactNode }) {
  return (
    <Collapsible className={cn("disclosure", className)} {...props}>
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          className="disclosure-trigger group h-auto w-full justify-start whitespace-normal rounded-lg px-3 py-2 text-left"
        >
          <ChevronRight className="size-3.5 transition-transform group-aria-expanded:rotate-90" />
          {label}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent forceMount className="data-[state=closed]:hidden">
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}
export function Action({
  children,
  submit,
  label,
  danger = false,
}: {
  children: ReactNode;
  submit: (value: (key: string) => string, key: string) => Promise<unknown>;
  label: string;
  danger?: boolean;
}) {
  const { t, errorText } = useI18n();
  const { busy, begin, finish } = usePendingAction();
  const [error, setError] = useState("");
  const keys = useRef(new Map<string, string>());
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!begin()) return;
        setError("");
        try {
          const form = e.currentTarget;
          const input = new FormData(form);
          const signature = JSON.stringify([...input]);
          const key =
            keys.current.get(signature) ??
            Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
          keys.current.set(signature, key);
          const result = await submit(
            (name) => String(input.get(name) ?? "").trim(),
            key,
          );
          if (
            result &&
            typeof result === "object" &&
            "status" in result &&
            result.status === "failed"
          )
            throw Error(
              "errorCode" in result
                ? String(result.errorCode)
                : "Request rejected",
            );
          keys.current.delete(signature);
          form.reset();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Unable to save changes.");
        } finally {
          finish();
        }
      }}
    >
      <FieldSet className="grid min-w-0 gap-3.5" disabled={busy}>
        {children}
        {error && <FieldError>{errorText(error)}</FieldError>}
        <Button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          variant={danger ? "destructive" : "default"}
        >
          {t(busy ? "Saving…" : label)}
        </Button>
      </FieldSet>
    </form>
  );
}
export function DetailHeader({
  parent,
  title,
  children,
}: {
  parent: string;
  title: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header className="detail-header">
      <Button
        variant="outline"
        size="icon-sm"
        type="button"
        className="back"
        aria-label={t("Back")}
        onClick={() => goBack(parent)}
      >
        <ArrowLeft />
      </Button>
      <a href={"#" + encodeURIComponent(parent)}>{t(parent)}</a>
      <span aria-hidden>/</span>
      <strong title={title}>{title}</strong>
      {children && <div className="detail-actions">{children}</div>}
    </header>
  );
}

export function Neighbors({
  records,
  id,
  href,
  noun,
}: {
  records: { _id: string }[];
  id: string;
  href: (id: string) => string;
  noun: string;
}) {
  const { t } = useI18n();
  const index = records.findIndex((r) => r._id === id);
  if (index < 0 || records.length < 2) return null;
  const before = records[index - 1],
    after = records[index + 1];
  return (
    <div className="neighbors">
      {before ? (
        <Button asChild variant="ghost" size="icon-sm">
          <a href={href(before._id)} aria-label={t("Previous " + noun)}>
            <ChevronUp />
          </a>
        </Button>
      ) : (
        <span>
          <ChevronUp />
        </span>
      )}
      {after ? (
        <Button asChild variant="ghost" size="icon-sm">
          <a href={href(after._id)} aria-label={t("Next " + noun)}>
            <ChevronDown />
          </a>
        </Button>
      ) : (
        <span>
          <ChevronDown />
        </span>
      )}
    </div>
  );
}

export function StatusViews({
  name,
  values,
}: {
  name: string;
  values: string[];
}) {
  const { t } = useI18n();
  const current = queryParam("status");
  const displayStatus = (value: string) => {
    const text = t(value);
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  return (
    <>
      <div className="views" role="group" aria-label={t(name)}>
        {["", ...values].map((value) => (
          <Button
            variant="ghost"
            size="sm"
            key={value}
            aria-pressed={current === value}
            type="button"
            onClick={() => setParam("status", value)}
          >
            {value ? displayStatus(value) : t("All")}
          </Button>
        ))}
      </div>
      <NativeSelect
        size="sm"
        className="view-select"
        aria-label={t(name)}
        value={current}
        onChange={(e) => setParam("status", e.target.value)}
      >
        <NativeSelectOption value="">{t("All statuses")}</NativeSelectOption>
        {values.map((v) => (
          <NativeSelectOption key={v} value={v}>
            {displayStatus(v)}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </>
  );
}
type SortValue = string | bigint | number;
function compare(alphabet: Intl.Collator, a: SortValue, b: SortValue) {
  return typeof a === "string" || typeof b === "string"
    ? alphabet.compare(String(a), String(b))
    : a < b
      ? -1
      : a > b
        ? 1
        : 0;
}

export function List<T>({
  name,
  rows,
  terms,
  headers,
  render,
  children,
  empty,
  sorts,
  selectLabel,
  bulk,
}: {
  name: string;
  rows: T[];
  terms: (r: T) => string;
  headers: string[];
  render: (r: T) => ReactNode;
  selectLabel?: (r: T) => string;
  bulk?: (ids: string[]) => ReactNode;
  children?: ReactNode;
  empty?: ReactNode;
  sorts?: Record<string, (r: T) => SortValue>;
}) {
  const { t, locale } = useI18n();
  const query = queryParam("q");
  const sort = queryParam("sort");
  const desc = sort.startsWith("-");
  const field = desc ? sort.slice(1) : sort;
  const value =
    sorts && Object.hasOwn(sorts, field) && headers.includes(field)
      ? sorts[field]
      : undefined;
  const visible = rows.filter((row) =>
    terms(row).toLowerCase().includes(query.trim().toLowerCase()),
  );
  if (value) {
    const alphabet = new Intl.Collator(locale, {
      numeric: true,
      sensitivity: "base",
    });
    visible.sort(
      (a, b) => (desc ? -1 : 1) * compare(alphabet, value(a), value(b)),
    );
  }
  const placeholder = t("Search " + name);
  const filtered = !!(
    query ||
    queryParam("status") ||
    queryParam("location") ||
    queryParam("tag")
  );
  const clear = () => {
    for (const key of ["q", "status", "location", "tag"])
      if (queryParam(key)) setParam(key, "");
  };
  if (!rows.length && !filtered && empty)
    return <Empty className="empty-store">{empty}</Empty>;
  return (
    <section className="records" data-list={name}>
      <header className="tools">
        <InputGroup className="search border-transparent shadow-none">
          <InputGroupInput
            type="search"
            placeholder={placeholder}
            aria-label={placeholder}
            value={query}
            onChange={(e) => setParam("q", e.target.value)}
          />
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
        </InputGroup>
        {children}
        <small className="record-count">
          {t(visible.length === 1 ? "{count} result" : "{count} results", {
            count: visible.length,
          })}
        </small>
      </header>
      {visible.length ? (
        <Table
          key={JSON.stringify([query, queryParam("status")])}
          bulk={bulk}
          labels={selectLabel ? visible.map(selectLabel) : undefined}
          headers={headers}
          sortable={sorts ? Object.keys(sorts) : []}
          sort={sort}
        >
          {visible.map(render)}
        </Table>
      ) : (
        <Empty className="no-results">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search />
            </EmptyMedia>
            <EmptyTitle>
              {t(filtered ? "No matching records" : "No " + name + " yet")}
            </EmptyTitle>
          </EmptyHeader>
          {filtered && (
            <Button type="button" variant="outline" onClick={clear}>
              {t("Clear search and filters")}
            </Button>
          )}
        </Empty>
      )}
    </section>
  );
}
const numericColumn =
  /^(amount|total|price|available|value|committed|on hand|items|balance|wallet balance|held|replies|orders|variants)$/i;
type CellProps = {
  children?: ReactNode;
  "data-label"?: string;
  "data-numeric"?: boolean;
};
function labelRow(
  row: ReactNode,
  headers: string[],
  t: (key: string) => string,
  checkbox?: ReactNode,
) {
  if (!isValidElement<CellProps>(row) || row.type !== TableRow) return row;
  let column = 0;
  return cloneElement(
    row,
    {},
    Children.map(row.props.children, (cell) => {
      if (!isValidElement<CellProps>(cell) || cell.type !== TableCell)
        return cell;
      const label = headers[column++] ?? "";
      return cloneElement(
        cell,
        { "data-label": t(label), "data-numeric": numericColumn.test(label) },
        column === 1 && checkbox ? (
          <div className="select-record">
            {checkbox}
            {cell.props.children}
          </div>
        ) : (
          cell.props.children
        ),
      );
    }),
  );
}
export function Table({
  headers,
  children,
  sortable = [],
  sort = "",
  labels,
  bulk,
}: {
  headers: string[];
  children: ReactNode[];
  sortable?: string[];
  sort?: string;
  labels?: string[];
  bulk?: (ids: string[]) => ReactNode;
}) {
  const { t } = useI18n();
  const [selection, select] = useState<Set<string>>(new Set());
  const [only, showOnly] = useState(false);
  const ids = children.map((node, i) =>
    String(isValidElement(node) ? node.key : i),
  );
  const count = ids.filter((id) => selection.has(id)).length;
  function change(next: Set<string>) {
    select(next);
    if (!next.size) showOnly(false);
  }
  return (
    <>
      {labels && count > 0 && (
        <div className="selection">
          <strong>{t("{count} selected", { count })}</strong>
          {bulk?.(ids.filter((id) => selection.has(id)))}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => showOnly(!only)}
          >
            {t(only ? "Show all" : "Show selected")}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => change(new Set())}
          >
            {t("Clear selection")}
          </Button>
        </div>
      )}
      <div className="scroll">
        <DataTable>
          <TableHeader>
            <TableRow>
              {headers.map((h, i) => {
                const dir =
                  sort === h
                    ? "ascending"
                    : sort === "-" + h
                      ? "descending"
                      : undefined;
                const Icon =
                  dir === "ascending"
                    ? ArrowUp
                    : dir === "descending"
                      ? ArrowDown
                      : ArrowUpDown;
                return (
                  <TableHead
                    key={i}
                    scope="col"
                    aria-sort={h ? dir : undefined}
                    data-numeric={numericColumn.test(h)}
                  >
                    {i === 0 && labels && (
                      <Checkbox
                        className="select-all"
                        aria-label={t("Select all results")}
                        checked={
                          count === children.length
                            ? true
                            : count > 0
                              ? "indeterminate"
                              : false
                        }
                        onCheckedChange={(checked) =>
                          change(new Set(checked === true ? ids : []))
                        }
                      />
                    )}
                    {sortable.includes(h) ? (
                      <Button
                        variant="ghost"
                        className="h-auto"
                        type="button"
                        onClick={() =>
                          setParam(
                            "sort",
                            dir === "ascending" ? "-" + h : dir ? "" : h,
                          )
                        }
                      >
                        {t(h)}
                        <Icon />
                      </Button>
                    ) : (
                      t(h)
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {children.length ? (
              children.map((r, i) => {
                const id = ids[i];
                if (only && count && !selection.has(id)) return null;
                return labelRow(
                  r,
                  headers,
                  t,
                  labels && (
                    <Checkbox
                      aria-label={t("Select {name}", { name: labels[i] })}
                      checked={selection.has(id)}
                      onCheckedChange={(checked) => {
                        const next = new Set(selection);
                        if (checked === true) next.add(id);
                        else next.delete(id);
                        change(next);
                      }}
                    />
                  ),
                );
              })
            ) : (
              <TableRow>
                <TableCell colSpan={headers.length}>
                  {t("No matching records")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </DataTable>
      </div>
    </>
  );
}
export function Link({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="link"
      className="link h-auto min-w-0 whitespace-normal p-0"
      onClick={onClick}
    >
      {children}
      <ChevronRight />
    </Button>
  );
}
