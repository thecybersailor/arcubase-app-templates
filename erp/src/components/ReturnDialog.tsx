import { useI18n } from "../i18n.js";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "./ui/dialog.js";
import { Button } from "./ui/button.js";
import { Checkbox } from "./ui/checkbox.js";
import {
  Feedback,
  useReturnFocus,
  Field,
  Num,
  flow,
  Notice,
} from "./Records.js";
import { useWorkspace } from "../lib/workspace.js";
import { positive } from "../lib/decimal.js";

export type ReturnDraft = {
  detailId: Id<"moveDetails">;
  qty: string;
  offset: boolean;
};
type Props = {
  pickingId: Id<"pickings">;
  version: number;
  no: string;
  from: string;
  to: string;
  purchase: boolean;
  name: string;
  unit: string;
  left: string;
  draft: ReturnDraft;
  change: (draft: ReturnDraft) => void;
  close: () => void;
};
export function ReturnDialog({
  pickingId,
  version,
  no,
  from,
  to,
  purchase,
  name,
  unit,
  left,
  draft,
  change,
  close,
}: Props) {
  const { t } = useI18n();
  const focus = useReturnFocus();
  const { request, go } = useWorkspace();
  const create = useMutation(api.returns.create);
  function submit() {
    const { detailId, qty, offset } = draft;
    request.submit(
      "returns.create",
      (requestId) =>
        create({
          pickingId,
          expectedVersion: version,
          detailId,
          qty,
          requestId,
          ...(purchase ? { offset } : {}),
        }),
      (r) => go("/operations/" + r.pickingId, "退货单已创建，等待验证"),
      pickingId,
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !request.busy) close();
      }}
    >
      <DialogContent {...focus} showCloseButton={!request.busy}>
        <DialogHeader>
          <DialogTitle>{t("创建退货单")}</DialogTitle>
          <DialogDescription>
            {no} {t("· 创建后需单独验证才会改变库存。")}
          </DialogDescription>
        </DialogHeader>
        <div className="between">
          {name}
          {flow(to, from)}
        </div>
        <div inert={request.busy} className="grid gap-4">
          <Field name={t("退货数量 · 可退") + " " + left + " " + unit}>
            <Num
              label={t("退货数量")}
              v={draft.qty}
              set={(qty) => change({ ...draft, qty })}
            />
          </Field>
          {purchase && (
            <label className="flex items-center gap-2">
              <Checkbox
                checked={draft.offset}
                onCheckedChange={(offset) =>
                  change({ ...draft, offset: offset === true })
                }
              />
              {t("冲减采购已收量")}
            </label>
          )}
        </div>
        {!positive(left) && <Notice>{t("该明细已无可退数量。")}</Notice>}
        <Feedback />
        <DialogFooter>
          <Button variant="outline" disabled={request.busy} onClick={close}>
            {t("取消")}
          </Button>
          {positive(left) && (
            <Button
              disabled={request.busy}
              loading={request.pending}
              onClick={submit}
            >
              {t("生成反向单")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
