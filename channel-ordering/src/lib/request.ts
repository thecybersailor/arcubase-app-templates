import { useRef, useState } from "react";
import { runExclusive } from "./runExclusive.js";

export type ActionResult<T = unknown> =
  | { ok: true; data: T; requestId: string }
  | { ok: false; code: string; message: string; requestId: string };

export function useAction() {
  const lock = useRef(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>(null);

  async function run<T>(
    key: string,
    fn: (requestId: string) => Promise<ActionResult<T>>,
    successText?: string,
  ): Promise<ActionResult<T> | undefined> {
    let out: ActionResult<T> | undefined;
    await runExclusive(lock, async () => {
      setBusyKey(key);
      setBanner(null);
      try {
        const requestId =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
        const res = await fn(requestId);
        if (res.ok) {
          if (successText) setBanner({ kind: "ok", text: successText });
        } else {
          setBanner({ kind: "error", text: res.message });
        }
        out = res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "操作失败，请稍后重试";
        setBanner({ kind: "error", text: msg });
        out = undefined;
      } finally {
        setBusyKey(null);
      }
    });
    return out;
  }

  return {
    busyKey,
    busy: busyKey !== null,
    banner,
    clearBanner: () => setBanner(null),
    run,
  };
}

export function fmtMoney(val: string | number | undefined) {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return "¥0.00";
  return (
    "¥" +
    n.toLocaleString("zh-CN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export function fmtDateTime(ts: number | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function fmtDate(ts: number | undefined) {
  if (!ts) return "—";
  return new Date(ts).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}
