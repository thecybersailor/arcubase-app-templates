import { useRef, useState } from "react";
import { useI18n } from "./i18n";

export function usePendingAction() {
  const lock = useRef(false);
  const [pending, setPending] = useState<string>();
  function begin(key = "submit") {
    // A second submit can fire before React commits disabled to the DOM.
    if (lock.current) return false;
    lock.current = true;
    setPending(key);
    return true;
  }
  function finish() {
    lock.current = false;
    setPending(undefined);
  }
  return {
    pending,
    busy: pending !== undefined,
    isLocked: () => lock.current,
    begin,
    finish,
  };
}

export function LoadingRows({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="w-full min-w-0">
      <span className="sr-only">{label ?? t("Loading…")}</span>
      <div
        aria-hidden="true"
        className="grid gap-4 rounded-xl border bg-white p-4 motion-safe:animate-pulse"
      >
        <div className="h-5 w-1/3 rounded bg-muted" />
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center gap-4 border-t pt-4">
            <div className="size-9 shrink-0 rounded-lg bg-muted" />
            <div className="grid flex-1 gap-2">
              <div className="h-3 w-3/5 rounded bg-muted" />
              <div className="h-3 w-2/5 rounded bg-muted" />
            </div>
            <div className="h-4 w-1/5 rounded bg-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function WorkspaceSkeleton({ label }: { label: string }) {
  const consent =
    location.pathname === "/mcp-connect" &&
    new URLSearchParams(location.search).has("request");
  if (consent)
    return (
      <main className="grid min-h-dvh place-items-center p-5">
        <div className="w-full max-w-xl">
          <LoadingRows label={label} />
        </div>
      </main>
    );
  return (
    <div className="ws-shell">
      <aside className="ws-side" aria-hidden="true">
        <div className="grid gap-7 p-4 motion-safe:animate-pulse">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="h-4 rounded bg-neutral-200" />
          ))}
        </div>
      </aside>
      <div className="ws-inset">
        <div className="ws-top" aria-hidden="true">
          <div className="h-4 w-36 rounded bg-muted" />
        </div>
        <main className="ws-page">
          <div className="h-7 w-28 rounded bg-muted" aria-hidden="true" />
          <LoadingRows label={label} />
        </main>
      </div>
    </div>
  );
}
