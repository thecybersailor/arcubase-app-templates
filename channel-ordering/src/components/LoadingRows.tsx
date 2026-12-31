import { useI18n } from "../i18n.js";
import { Skeleton } from "./ui/skeleton.js";

export function LoadingRows({
  label,
  detail = false,
}: {
  label?: string;
  detail?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label ?? t("加载中")}
      className="grid w-full min-w-0 gap-3"
    >
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className={
            detail
              ? "grid gap-3 rounded-xl border bg-white p-4"
              : "flex items-center gap-3 py-2"
          }
        >
          <Skeleton className={detail ? "h-4 w-1/3" : "size-9 shrink-0"} />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          {!detail && <Skeleton className="h-5 w-14" />}
        </div>
      ))}
    </div>
  );
}
