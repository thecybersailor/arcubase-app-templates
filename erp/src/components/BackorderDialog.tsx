import { useI18n } from "../i18n.js";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog.js";
import { Button } from "./ui/button.js";
import { Feedback, useReturnFocus } from "./Records.js";
import { useWorkspace } from "../lib/workspace.js";

type Props = {
  no: string;
  rows: { name: string; left: string; unit: string }[];
  close: () => void;
  validate: (remainder: "create" | "cancel") => void;
};
export function BackorderDialog({ no, rows, close, validate }: Props) {
  const { t } = useI18n();
  const focus = useReturnFocus();
  const { request } = useWorkspace();
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !request.busy) close();
      }}
    >
      <DialogContent {...focus} showCloseButton={!request.busy}>
        <DialogHeader>
          <DialogTitle>{t("处理剩余需求")}</DialogTitle>
          <DialogDescription>
            {no} {t("· 创建欠单将保留余量，不创建则取消剩余作业。")}
          </DialogDescription>
        </DialogHeader>
        {rows.map((r, i) => (
          <div key={i} className="between">
            <span>{r.name}</span>
            <b>
              {t("剩余")} {r.left} {r.unit}
            </b>
          </div>
        ))}
        <Feedback />
        <DialogFooter>
          <Button variant="outline" disabled={request.busy} onClick={close}>
            {t("返回修改")}
          </Button>
          <Button
            disabled={request.busy}
            loading={request.action === "cancel"}
            variant="secondary"
            onClick={() => validate("cancel")}
          >
            {t("不创建欠单")}
          </Button>
          <Button
            loading={request.action === "create"}
            disabled={request.busy}
            onClick={() => validate("create")}
          >
            {t("创建欠单")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
