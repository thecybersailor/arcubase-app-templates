import { runExclusive } from "../lib/runExclusive.js";
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { LoaderCircle } from "lucide-react";
import { useI18n } from "../i18n.js";
import { Button } from "./ui/button.js";

export function usePendingAction() {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const run = (work: () => Promise<void>) =>
    runExclusive(lock, async () => {
      setPending(true);
      try {
        await work();
      } finally {
        setPending(false);
      }
    });
  return { pending, run };
}

export function Spinner() {
  return <LoaderCircle aria-hidden className="inline size-4 shrink-0 motion-safe:animate-spin" />;
}

const Group = createContext<ReturnType<typeof usePendingAction> | null>(null);
export function ActionGroup({ children, className }: { children: ReactNode; className: string }) {
  const action = usePendingAction();
  return (
    <Group.Provider value={action}>
      <fieldset className={"min-w-0 " + className} disabled={action.pending}>
        {children}
      </fieldset>
    </Group.Provider>
  );
}

type Props = ComponentProps<typeof Button>;
export function AsyncButton({
  plain,
  children,
  disabled,
  onClick,
  ...props
}: Omit<Props, "onClick"> & { plain?: boolean; onClick: () => Promise<void> }) {
  const local = usePendingAction();
  const group = useContext(Group);
  const Comp = plain ? "button" : Button;
  const click = () => local.run(onClick);
  return (
    <Comp
      type="button"
      {...props}
      disabled={disabled || local.pending || group?.pending}
      aria-busy={local.pending}
      onClick={() => (group ? group.run(click) : click())}
    >
      {local.pending && <Spinner />}
      {children}
    </Comp>
  );
}

const Submitting = createContext(false);
export function AsyncForm({
  loading,
  onSubmit,
  ...props
}: ComponentProps<"form"> & { loading?: boolean }) {
  const { pending, run } = usePendingAction();
  if (loading) return <Loading variant="form" />;
  return (
    <Submitting.Provider value={pending}>
      <form
        {...props}
        aria-busy={pending}
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            await onSubmit?.(event);
          });
        }}
      />
    </Submitting.Provider>
  );
}
export function SubmitButton({ children, disabled, ...props }: Props) {
  const pending = useContext(Submitting);
  return (
    <Button {...props} type="submit" disabled={disabled || pending} aria-busy={pending}>
      {pending && <Spinner />}
      {children}
    </Button>
  );
}

type Variant = "rows" | "form" | "metrics" | "board" | "report" | "shell";
export function Loading({ variant = "rows" }: { variant?: Variant }) {
  const { t } = useI18n();
  const metrics = variant === "metrics" || variant === "report";
  return (
    <div
      role="status"
      aria-label={t("加载中…")}
      aria-busy="true"
      data-slot="skeleton"
      className="w-full min-w-0 motion-safe:animate-pulse"
    >
      <div aria-hidden className={variant === "shell" ? "flex min-h-dvh gap-5 p-5" : ""}>
        {variant === "shell" && <div className="hidden w-56 rounded-xl bg-muted md:block" />}
        <div className="min-w-0 flex-1 space-y-4">
          {metrics && (
            <div
              className={
                variant === "report"
                  ? "grid grid-cols-2 gap-3 lg:grid-cols-4"
                  : "grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1fr_1.6fr]"
              }
            >
              {(variant === "report" ? [0, 1, 2, 3] : [0, 1, 2]).map((i) => (
                <div
                  key={i}
                  className={
                    i === 2 && variant === "metrics"
                      ? "hidden sm:block col-span-2 h-32 rounded-xl bg-muted lg:col-span-1"
                      : "h-32 rounded-xl bg-muted"
                  }
                />
              ))}
            </div>
          )}
          {variant === "report" ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="h-64 rounded-xl bg-muted" />
              <div className="h-64 rounded-xl bg-muted" />
            </div>
          ) : variant === "board" ? (
            <div className="flex gap-3 overflow-hidden">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="min-w-[82%] flex-1 space-y-3 rounded-xl border p-3 sm:min-w-52"
                >
                  <div className="h-5 w-1/2 rounded bg-muted" />
                  <div className="h-32 rounded-lg bg-muted" />
                  <div className="h-32 rounded-lg bg-muted" />
                </div>
              ))}
            </div>
          ) : (
            variant !== "metrics" && (
              <div className={variant === "form" ? "space-y-5" : "divide-y px-4"}>
                {Array.from({ length: variant === "form" ? 4 : 6 }, (_, i) => (
                  <div
                    key={i}
                    className={
                      variant === "form"
                        ? "space-y-2"
                        : "grid grid-cols-2 items-center gap-5 py-5 sm:grid-cols-4"
                    }
                  >
                    <div className="h-4 w-2/3 rounded bg-muted" />
                    <div
                      className={
                        variant === "form" ? "h-9 rounded-md bg-muted" : "h-4 rounded bg-muted"
                      }
                    />
                    {variant !== "form" && (
                      <>
                        <div className="hidden h-4 rounded bg-muted sm:block" />
                        <div className="hidden h-4 w-1/2 rounded bg-muted sm:block" />
                      </>
                    )}
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
