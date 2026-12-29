import { useI18n } from "../i18n";
import { Skeleton } from "./ui/skeleton";

export function LoadingRows({
  label,
  rows = 3,
}: {
  label: string;
  rows?: number;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      className="grid justify-self-stretch gap-3"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          className="flex items-center gap-4 rounded-xl border bg-white p-4"
        >
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="h-8 w-16" />
        </div>
      ))}
    </div>
  );
}

export function WorkspaceSkeleton() {
  const { t } = useI18n();
  const path = location.pathname;
  const compact =
    path.startsWith("/m/") ||
    path === "/kiosk" ||
    path === "/login" ||
    (path === "/mcp-connect" &&
      new URLSearchParams(location.search).has("request"));
  return (
    <main className="flex min-h-dvh">
      {!compact && (
        <aside
          className="hidden w-[236px] shrink-0 bg-muted p-5 md:block"
          aria-hidden
        >
          <Skeleton className="mb-10 h-8 w-36" />
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="mb-5 h-5 w-4/5" />
          ))}
        </aside>
      )}
      <section
        className={
          compact ? "mx-auto w-full max-w-xl p-4" : "min-w-0 flex-1 p-4 md:p-6"
        }
      >
        <Skeleton className="mb-8 h-6 w-36" />
        <div className="mb-5 flex justify-between">
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-20" />
        </div>
        <LoadingRows
          label={t("正在核验登录身份与岗位权限…")}
          rows={compact ? 3 : 6}
        />
      </section>
    </main>
  );
}
