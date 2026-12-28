import { Bell } from "lucide-react";
import { useI18n } from "../i18n.js";
import { Button } from "./ui/button.js";

export function InboxButton({
  unread,
  onOpen,
}: {
  unread: number;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const label = t("消息中心");
  return (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="inbox-button"
      aria-label={label}
      aria-description={t("{count} 条未读消息", { count: unread })}
      onClick={onOpen}
    >
      <Bell aria-hidden />
      {unread > 0 && (
        <b aria-hidden className="unread">
          {unread}
        </b>
      )}
    </Button>
  );
}
