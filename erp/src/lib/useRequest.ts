import { useState, useRef, useEffect } from "react";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { denied, type Result } from "./useView.js";

export type Message = string | [string, Record<string, string | number>];
type Operation =
  | "products.create"
  | "purchase.save"
  | "sales.save"
  | "purchase.confirm"
  | "sales.confirm"
  | "purchase.approve"
  | "operations.reserve"
  | "operations.validate"
  | "operations.transfer"
  | "returns.create"
  | "returns.validate"
  | "counts.apply";
type Recovery = {
  requestId: string;
  message: string;
  label: string;
  resume: () => void;
  edit?: () => void;
};

export function useRequest(deny: () => void, refresh: () => void) {
  const lookup = useMutation(api.requests.lookup);
  const [action, setAction] = useState<string>();
  const [recovery, setRecovery] = useState<Recovery>();
  const [error, setError] = useState<Message>("");
  const [message, setMessage] = useState<Message>("");
  const locked = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const clear = () => {
    setError("");
    setMessage("");
  };
  function submit<T>(
    operation: Operation,
    send: (requestId: string) => Promise<Result<T>>,
    success: (data: T) => void,
    targetId?: string,
    intent: string = operation,
  ) {
    if (locked.current) return;
    locked.current = true;
    clear();
    const requestId = crypto.randomUUID();
    function finish(result: Result<T>) {
      if (!active.current) return;
      locked.current = false;
      setAction(undefined);
      setRecovery(undefined);
      if (result.ok) {
        refresh();
        success(result.data);
      } else if (denied(result)) deny();
      else {
        setError(result.message);
        if (result.code === "CONFLICT") refresh();
      }
    }
    function pause(message: string, retry = false) {
      if (!active.current) return;
      setAction(undefined);
      let resumed = false;
      const once = (fn: () => void) => () => {
        if (!resumed && active.current) {
          resumed = true;
          fn();
        }
      };
      setRecovery({
        message,
        requestId,
        label: retry ? "重试原请求" : "重新核对",
        resume: once(retry ? execute : verify),
        edit: retry
          ? once(() => {
              locked.current = false;
              setRecovery(undefined);
            })
          : undefined,
      });
    }
    async function verify() {
      if (!active.current) return;
      setAction(intent);
      setRecovery(undefined);
      try {
        const result = await lookup({
          requestId,
          operation,
          ...(targetId ? { targetId } : {}),
        });
        if (!result.ok) {
          if (denied(result)) finish(result);
          else pause(result.message);
          return;
        }
        const receipt = result.data;
        if (receipt.status === "succeeded" && receipt.result !== undefined)
          finish({ ok: true, data: receipt.result as T });
        else if (receipt.status === "not_found")
          pause("未找到提交记录，可按原内容重试。", true);
        else pause("请求处理中，请稍后核对。");
      } catch {
        pause("暂时无法核对提交结果，请恢复连接后重试。");
      }
    }
    async function execute() {
      setAction(intent);
      setRecovery(undefined);
      let result: Result<T>;
      try {
        result = await send(requestId);
      } catch {
        await verify();
        return;
      }
      finish(result);
    }
    void execute();
  }
  return {
    action,
    pending: !!action,
    busy: !!action || !!recovery,
    recovery,
    error,
    setError,
    message,
    setMessage,
    clear,
    submit,
  };
}
