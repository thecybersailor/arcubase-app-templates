import { useEffect, useRef, useState, type ReactNode } from "react";
import { Box, ChevronRight, Search, X } from "lucide-react";
import type { FunctionArgs, FunctionReference } from "arcubase/server";
import type { Doc, TableNames } from "../arcubase/_generated/dataModel";
export type { Doc };
export type Snapshot = { role: "manager" | "fulfillment" } & {
  [K in Exclude<
    TableNames,
    "carts" | "cartLines" | "customerAddresses"
  >]: Doc<K>[];
};
type Run = <M extends FunctionReference<"mutation">>(
  method: M,
  args: FunctionArgs<M>,
) => Promise<unknown>;
export type Session = { data: Snapshot; run: Run; leave?: () => void };
export type Panel =
  | { view: "product" | "location" | "collection" | "discount" }
  | { view: "item" | "stock" | "order" | "customer" | "ticket"; id: string };
export type Context = Session & {
  open: (p: Panel | null) => void;
  money: (value: bigint) => string;
};
export const date = (timestamp: number) =>
  new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
export const decimal = (v: bigint) =>
  String(v / 100n) + "." + String(v % 100n).padStart(2, "0");
export function minor(s: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(s))
    throw Error("Use an amount with up to two decimal places.");
  const [n, c = ""] = s.split(".");
  return BigInt(n) * 100n + BigInt(c.padEnd(2, "0"));
}
export function Badge({ text }: { text: string }) {
  return (
    <span className="badge" data-status={text}>
      {text.replace(/([a-z])([A-Z])/g, "$1 $2")}
    </span>
  );
}
export function Photo({ product }: { product?: Doc<"products"> }) {
  const src = product?.imageUrls[0];
  return src ? (
    <img className="photo" src={src} alt="" />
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
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog aria-label={title} ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button className="icon" onClick={close} aria-label="Close">
          <X />
        </button>
      </header>
      <div className="body">{children}</div>
    </dialog>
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const keys = useRef(new Map<string, string>());
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const form = e.currentTarget;
        const input = new FormData(form);
        const signature = JSON.stringify([...input]);
        const key =
          keys.current.get(signature) ??
          Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
        keys.current.set(signature, key);
        setBusy(true);
        setError("");
        try {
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
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy}>
        {children}
        {error && <p role="alert">{error}</p>}
        <button type="submit" className={danger ? "danger" : "primary"}>
          {busy ? "Saving…" : label}
        </button>
      </fieldset>
    </form>
  );
}
export function List<T>({
  name,
  rows,
  terms,
  headers,
  render,
  children,
}: {
  name: string;
  rows: T[];
  terms: (r: T) => string;
  headers: string[];
  render: (r: T) => ReactNode;
  children?: ReactNode;
}) {
  const [query, setQuery] = useState("");
  const visible = rows.filter((r) =>
    terms(r).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const placeholder = "Search " + name;
  return (
    <section>
      <header>
        <label className="search">
          <Search />
          <input
            type="search"
            placeholder={placeholder}
            aria-label={placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {children}
      </header>
      <Table headers={headers}>{visible.map(render)}</Table>
    </section>
  );
}
export function Table({
  headers,
  children,
}: {
  headers: string[];
  children: ReactNode[];
}) {
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children.length ? (
            children
          ) : (
            <tr>
              <td colSpan={headers.length}>No matching records</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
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
    <button className="link" onClick={onClick}>
      {children}
      <ChevronRight />
    </button>
  );
}
