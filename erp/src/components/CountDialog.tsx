import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog.js";
import { Button } from "./ui/button.js";
import { Feedback, useReturnFocus, Notice, flow } from "./Records.js";
import { useWorkspace } from "../lib/workspace.js";

type Props = {
  description: string;
  warehouse: string;
  base: string;
  actual: string;
  diff: string;
  latest?: string;
  close: () => void;
  apply: () => void;
};
export function CountDialog({
  description,
  warehouse,
  base,
  actual,
  diff,
  latest,
  close,
  apply,
}: Props) {
  const focus = useReturnFocus();
  const { request } = useWorkspace();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !request.busy) close();
      }}
    >
      <DialogContent {...focus} showCloseButton={!request.busy}>
        <DialogHeader>
          <DialogTitle>应用盘点差异</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div>
          在手 {base}　实盘 {actual}　差异 {diff}
        </div>
        {diff === "0"
          ? "无差异，不生成移动。"
          : diff.startsWith("-")
            ? flow(warehouse, "盘点调整")
            : flow("盘点调整", warehouse)}
        {latest !== undefined && (
          <Notice kind="warn">
            库存底数已变化，最新在手 {latest}。请取消后重新核对。
          </Notice>
        )}
        <Feedback />
        <DialogFooter>
          <Button disabled={request.busy} variant="outline" onClick={close}>
            取消
          </Button>
          <Button
            disabled={request.busy || latest !== undefined}
            onClick={apply}
          >
            确认应用
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
