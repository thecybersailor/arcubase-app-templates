import type { FunctionResult } from "arcubase/server";
import { createContext, useContext, useEffect, useState } from "react";
import { useArcubaseAuth, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";

export type Data<F> =
  Extract<FunctionResult<F>, { ok: true }> extends { data: infer T }
    ? T
    : never;
export type View =
  | "operations"
  | "purchase"
  | "sales"
  | "products"
  | "ledger"
  | "counts"
  | "stock"
  | "options";
export type Failure = {
  ok: false;
  code: string;
  message: string;
  requestId: string;
};
export type Result<T> = { ok: true; data: T } | Failure;
export const unavailable = "记录不可用或无权访问";
export const denied = (error: Failure) =>
  ["UNAVAILABLE", "UNAUTHORIZED", "FORBIDDEN", "UNAUTHENTICATED"].includes(
    error.code,
  ) || error.message === unavailable;

export const ReadContext = createContext({
  revision: 0,
  connected: true,
  connectionCount: 0,
  deny: () => {},
});
export type ReadState<T> = { data?: T; error?: string; retry: () => void };

export function useView<A extends { requestId: string }, T>(
  view: View,
  read: (params: A) => Promise<Result<T>>,
  args: Omit<A, "requestId"> | null,
): ReadState<T> {
  const { revision, connected, connectionCount, deny } =
    useContext(ReadContext);
  const { isAuthenticated } = useArcubaseAuth();
  const signal = useQuery(
    api.session.watch,
    isAuthenticated && connected && args !== null ? { view } : "skip",
  );
  const [attempt, setAttempt] = useState(0);
  const params = JSON.stringify(args);
  const key = JSON.stringify([
    view,
    params,
    signal,
    revision,
    attempt,
    connectionCount,
  ]);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (signal === undefined || params === "null") return;
    let active = true;
    const requestId = crypto.randomUUID();
    const timer = window.setTimeout(() => {
      Promise.resolve()
        .then(() => read({ ...JSON.parse(params), requestId }))
        .then((result) => {
          if (!active) return;
          if (result.ok) setSnapshot({ key, data: result.data });
          else if (denied(result)) deny();
          else setSnapshot({ key, error: result.message });
        })
        .catch((error) => {
          if (!active) return;
          if (error?.code === "INVALID_ARGUMENT" || error?.code === "NOT_FOUND")
            deny();
          else
            setSnapshot({
              key,
              error: "读取失败，请检查连接或缩小筛选范围后重试。",
            });
        });
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [read, key, signal, params, deny]);
  if (!connected)
    return {
      error: "连接中断，恢复后将自动重新读取。",
      retry: () => setAttempt((n) => n + 1),
    };
  return {
    ...(snapshot?.key === key ? snapshot : {}),
    retry: () => setAttempt((n) => n + 1),
  };
}
