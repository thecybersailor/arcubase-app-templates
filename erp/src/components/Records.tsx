import { useI18n } from "../i18n.js";
import { useRef, useLayoutEffect, type ReactNode } from "react";
import {
  ArrowRight,
  LoaderCircle,
  AlertCircle,
  CircleCheck,
  Search,
  PackageOpen,
  ChevronRight,
  Plus,
} from "lucide-react";
import { PageHeader, Panel as ListPanel, Toolbar } from "./workspace-layout.js";
import { Button } from "./ui/button.js";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./ui/table.js";
import { Badge } from "./ui/badge.js";
import { Input } from "./ui/input.js";
import { NativeSelect, NativeSelectOption } from "./ui/native-select.js";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "./ui/sheet.js";
import { Alert, AlertDescription } from "./ui/alert.js";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "./ui/empty.js";
import { LoadingRows } from "./LoadingRows.js";

import { useWorkspace, titles, emptyFilters } from "../lib/workspace.js";
import type { Message } from "../lib/useRequest.js";
import type { ReadState } from "../lib/useView.js";

export const types = {
  stock: "计库存的实物",
  physical: "不计库存的实物",
  service: "服务",
};
export const tracks = { none: "不追踪", lot: "批次", serial: "序列号" };
export const choices = (
  dict: Record<string, string>,
  t: (key: string) => string,
) => Object.entries(dict).map(([value, label]) => ({ value, label: t(label) }));
export function Status({ s }: { s: string }) {
  const { t } = useI18n();
  return (
    <Badge variant="secondary" className={"pill s" + s}>
      <i />
      {t(s)}
    </Badge>
  );
}
export const flow = (a: string, b: string) => (
  <span className="inline-flex items-center gap-2">
    {a}
    <ArrowRight className="size-3.5 text-muted-foreground" />
    {b}
  </span>
);
export const showNum = (n: string) => (
  <span className={n.startsWith("-") ? "text-red-700 font-semibold" : ""}>
    {n}
  </span>
);
type Option = string | { label: string; value: string };
export function Pick({
  v,
  set,
  list,
  label,
}: {
  v: string;
  set: (v: string) => void;
  list: Option[];
  label: string;
}) {
  const { t } = useI18n();
  return (
    <NativeSelect
      value={v}
      aria-label={label}
      onChange={(e) => set(e.target.value)}
    >
      {list.map((p) => {
        const { label, value } =
          typeof p === "string" ? { value: p, label: t(p) } : p;
        return (
          <NativeSelectOption key={value} value={value}>
            {label}
          </NativeSelectOption>
        );
      })}
    </NativeSelect>
  );
}
export function Field({
  name,
  children,
}: {
  name: string;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-2 text-sm min-w-0">
      <span className="font-medium">{name}</span>
      {children}
    </label>
  );
}
export function Num({
  v,
  set,
  label,
  placeholder = "0",
}: {
  v: string;
  set: (v: string) => void;
  label: string;
  placeholder?: string;
}) {
  return (
    <Input
      type="number"
      aria-label={label}
      min="0"
      step="any"
      placeholder={placeholder}
      value={v}
      onChange={(e) => set(e.target.value)}
      onFocus={(e) => e.target.select()}
    />
  );
}
export function Notice({
  children,
  kind = "err",
}: {
  children: ReactNode;
  kind?: "err" | "ok" | "warn";
}) {
  return children ? (
    <Alert
      role={kind === "ok" ? "status" : "alert"}
      className={"notice " + kind}
    >
      {kind === "ok" ? <CircleCheck /> : <AlertCircle />}
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  ) : null;
}
export const productName = (p: { name: string; spec: string }) =>
  [p.name, p.spec].filter(Boolean).join(" · ");
export function Product({
  sku,
}: {
  sku: { name: string; code: string; spec: string };
}) {
  return (
    <div className="min-w-0">
      <strong>{productName(sku)}</strong>
      <small>{sku.code}</small>
    </div>
  );
}
export function Feedback() {
  const { t } = useI18n();
  function format(message: Message) {
    if (Array.isArray(message)) return t(...message);
    const remainder = "请选择如何处理剩余需求：";
    if (message.startsWith(remainder))
      return t(remainder) + message.slice(remainder.length);
    for (const issue of [
      "请填写批号",
      "请填写序列号",
      "实际数量不能为负数",
      "每个序列号只能登记一件",
      "序列号重复",
    ]) {
      if (message.endsWith(" " + issue))
        return message.slice(0, -issue.length) + t(issue);
    }
    return t(message);
  }
  const { request: r } = useWorkspace();
  if (r.pending)
    return (
      <div className="flex items-center gap-2 py-3" role="status">
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        {t("正在提交并核对结果…")}
      </div>
    );
  if (r.recovery)
    return (
      <Notice kind="warn">
        {format(r.recovery.message)} {t("请求号")} {r.recovery.requestId}
        <div className="flex flex-wrap gap-2">
          {r.recovery.edit && (
            <Button variant="outline" onClick={r.recovery.edit}>
              {t("返回修改")}
            </Button>
          )}
          <Button onClick={r.recovery.resume}>{t(r.recovery.label)}</Button>
        </div>
      </Notice>
    );
  return (
    <>
      <Notice>{format(r.error)}</Notice>
      <Notice kind="ok">{format(r.message)}</Notice>
    </>
  );
}
export function Loading({
  state,
  detail = false,
}: {
  state: ReadState<unknown>;
  detail?: boolean;
}) {
  const { t } = useI18n();
  const { go, session } = useWorkspace();
  return state.error ? (
    <Notice>
      {detail ? t("记录不可用或无权访问。") + " " : ""}
      {t(state.error)}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={state.retry}>
          {t("重试")}
        </Button>
        {detail && (
          <Button onClick={() => go("/" + session.home, "", true)}>
            {t("返回工作区")}
          </Button>
        )}
      </div>
    </Notice>
  ) : (
    <LoadingRows detail={detail} />
  );
}
export function useReturnFocus() {
  const target = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      target.current = document.activeElement as HTMLElement;
    },
    onCloseAutoFocus: (e: Event) => {
      e.preventDefault();
      if (target.current?.isConnected)
        target.current.focus({ preventScroll: true });
    },
  };
}
export function Panel({
  children,
  title,
  description,
  dialog = false,
}: {
  children: ReactNode;
  title: string;
  description?: string;
  dialog?: boolean;
}) {
  const { t } = useI18n();
  const { page, close, request } = useWorkspace();
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <SheetContent
        className="panel"
        showCloseButton={!request.busy}
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription>{description || t(titles[page])}</SheetDescription>
        </SheetHeader>
        <div className="body" inert={request.busy} onChange={request.clear}>
          {children}
        </div>
        {!dialog && (request.busy || request.error || request.message) && (
          <div className="px-6 pb-5">
            <Feedback />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
export function Actions({
  label,
  submit,
  disabled,
  loading,
}: {
  label: string;
  submit: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  const { t } = useI18n();
  const { close, request } = useWorkspace();
  return (
    <div className="actions">
      <Button variant="outline" disabled={request.busy} onClick={close}>
        {t("取消")}
      </Button>
      <Button
        loading={loading ?? request.pending}
        disabled={request.busy || disabled}
        onClick={submit}
      >
        {label}
      </Button>
    </div>
  );
}
export function Link({
  path,
  children,
}: {
  path: string;
  children: ReactNode;
}) {
  const { go, request } = useWorkspace();
  return (
    <a
      className="ref"
      href={path}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        e.currentTarget.focus({ preventScroll: true });
        if (!request.busy) go(path);
      }}
    >
      {children}
    </a>
  );
}
type RecordProps<T> = {
  heads: string[];
  state: ReadState<{ rows: T[]; total: number }>;
  make?: string;
  stats?: ReactNode;
  more?: ReactNode;
  placeholder?: string;
  options: Option[];
  all?: string;
  cells: (row: T) => ReactNode[];
  rowKey: (row: T) => string;
  detail?: boolean;
  dialog?: boolean;
};
export function Records<T>({
  heads,
  state,
  make,
  stats,
  more,
  placeholder,
  options,
  all,
  cells,
  rowKey,
  detail,
  dialog,
}: RecordProps<T>) {
  const { t } = useI18n();
  const {
    page,
    id,
    creating,
    create,
    filters: { q, filter, kind },
    filter: set,
    request,
  } = useWorkspace();
  const filtered = !!(q || filter || kind);
  function clear() {
    set(emptyFilters);
  }
  const columns = (detail ? [...heads, ""] : heads).map((h) => t(h));
  const data = state.data;
  const table = useRef<HTMLDivElement>(null);
  const position = useRef<{ top: number; left: number } | undefined>(undefined);
  useLayoutEffect(() => {
    if (data && position.current) {
      const scroller = table.current?.querySelector<HTMLElement>(
        "[data-slot=table-container]",
      );
      if (scroller) scroller.scrollLeft = position.current.left;
      window.scrollTo(0, position.current.top);
      if (!id && !creating) position.current = undefined;
    }
  }, [data, id, creating]);
  return (
    <>
      <PageHeader
        title={t(titles[page])}
        actions={
          make && (
            <Button onClick={create}>
              <Plus />
              {make}
            </Button>
          )
        }
      />
      {stats}
      <ListPanel className="records" role="region" aria-label={t(titles[page])}>
        <Toolbar className="tools">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-1/2 -translate-y-1/2 left-3 size-4 text-muted-foreground" />
            <Input
              className="pl-9"
              aria-label={t("搜索")}
              placeholder={placeholder || t("搜索商品、SKU 或追踪号")}
              value={q}
              onChange={(e) => set({ q: e.target.value })}
            />
          </div>
          {more}
          <Pick
            label={t("筛选")}
            v={filter}
            list={[{ value: "", label: all ?? t("全部仓库") }, ...options]}
            set={(filter) => set({ filter })}
          />
          {filtered && (
            <Button variant="ghost" size="sm" onClick={clear}>
              {t("清空筛选")}
            </Button>
          )}
        </Toolbar>
        {!id && !creating && !dialog && <Feedback />}
        {!data ? (
          <div className="p-3 sm:p-5">
            <Loading state={state} />
          </div>
        ) : (
          <div
            ref={table}
            className={"data " + page}
            onClickCapture={() => {
              if (detail)
                position.current = {
                  top: window.scrollY,
                  left:
                    table.current?.querySelector<HTMLElement>(
                      "[data-slot=table-container]",
                    )?.scrollLeft ?? 0,
                };
            }}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  {columns.map((h, i) => (
                    <TableHead key={i}>{h}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.rows.map((row) => {
                  const key = rowKey(row);
                  const values = cells(row);
                  if (detail) {
                    values[0] = (
                      <Link path={"/" + page + "/" + key}>{values[0]}</Link>
                    );
                    values.push(
                      <ChevronRight
                        size={15}
                        className="text-muted-foreground"
                      />,
                    );
                  }
                  return (
                    <TableRow
                      key={key}
                      className={detail ? "cursor-pointer" : ""}
                      onClick={(e) => {
                        if (
                          detail &&
                          !request.busy &&
                          !(e.target as HTMLElement).closest("a")
                        )
                          e.currentTarget.querySelector("a")?.click();
                      }}
                    >
                      {values.map((v, j) => (
                        <TableCell key={j} data-title={columns[j]}>
                          {v}
                        </TableCell>
                      ))}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            {!data.rows.length && (
              <Empty>
                <PackageOpen />
                <EmptyHeader>
                  <EmptyTitle>
                    {filtered ? t("没有匹配的记录") : t("暂无记录")}
                  </EmptyTitle>
                  <EmptyDescription>
                    {filtered
                      ? t("请调整关键词或筛选条件。")
                      : t("有新记录后将显示在这里。")}
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
            <div className="foot">
              {t("共 {count} 条记录", { count: data.total })}
            </div>
          </div>
        )}
      </ListPanel>
    </>
  );
}
