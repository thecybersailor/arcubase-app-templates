import { usePendingAction } from "./feedback";
import { useState } from "react";
import { Bell } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { api } from "../arcubase/_generated/api";
import type { Context } from "./ui";
import { useI18n } from "./i18n";
import { orderHref } from "./navigation";

export function MerchantInbox({
  data,
  run,
  dismiss,
}: Context & { dismiss: () => void }) {
  const { t, locale, errorText } = useI18n();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const { busy, pending, begin, finish } = usePendingAction();
  const inbox = data.inbox;
  if (!inbox) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          className="relative mr-2"
          size="icon"
          variant="ghost"
          aria-label={t("Staff inbox")}
        >
          <Bell />
          {inbox.unreadCount > 0 && (
            <span className="absolute -top-1 -right-1 rounded-full bg-red-600 px-1 text-xs text-white">
              {inbox.unreadCount}
            </span>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[80dvh] overflow-auto">
        <DialogTitle>{t("Staff inbox")}</DialogTitle>
        <DialogDescription>
          {inbox.unreadCount
            ? t("Unread ({count})", { count: inbox.unreadCount })
            : t("Recent notifications")}
        </DialogDescription>
        {error && <p role="alert">{error}</p>}
        {!inbox.messages.length && <p>{t("No notifications")}</p>}
        {inbox.messages.map((item) => {
          const target = item.target;
          if (!target) return null;
          const ticket = target.targetType === "ticket";
          const ref = ticket
            ? data.supportTickets.find((t) => t._id === target.targetId)
                ?.subject
            : data.orders.find((o) => o._id === target.targetId)?.number;
          return (
            <Button
              variant="ghost"
              key={item.messageId}
              className="h-auto w-full min-w-0 flex-col items-start overflow-hidden whitespace-normal text-left"
              aria-busy={pending === item.messageId}
              disabled={busy}
              onClick={async () => {
                if (!begin(item.messageId)) return;
                setError("");
                try {
                  if (item.isUnread)
                    await run(api.notifications.read, {
                      messageId: item.messageId,
                      seenVersion: item.messageVersion,
                    });
                  setOpen(false);
                  dismiss();
                  if (ref)
                    location.hash = ticket
                      ? "#Support?ticket=" + encodeURIComponent(target.targetId)
                      : orderHref(target.targetId);
                } catch (e) {
                  setError(
                    errorText(e instanceof Error ? e.message : String(e)),
                  );
                } finally {
                  finish();
                }
              }}
            >
              <span>
                {item.isUnread ? "● " : ""}
                {t(item.title)}
              </span>
              <span className="break-all text-sm">
                {ref ?? t("Message unavailable")}
              </span>
              <time className="text-xs text-stone-500">
                {new Date(item.createdAt).toLocaleString(locale)}
              </time>
            </Button>
          );
        })}
      </DialogContent>
    </Dialog>
  );
}
