import { usePendingAction, LoadingRows } from "./feedback";
import { useState } from "react";
import type { FunctionArgs, FunctionReturnType } from "arcubase/server";
import { Mail } from "lucide-react";
import { api } from "../arcubase/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useI18n } from "./i18n";
import type { Context } from "./ui";

type Preview = FunctionReturnType<typeof api.mail.preview>;

export function MailButton({
  ctx,
  target,
}: {
  ctx: Pick<Context, "action">;
  target: FunctionArgs<typeof api.mail.preview>["target"];
}) {
  const { t, errorText } = useI18n();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<Preview>();
  const { pending, busy, begin, finish } = usePendingAction();
  const sending = pending === "send";
  const [receipt, setReceipt] = useState("");
  const [error, setError] = useState("");

  async function preview() {
    if (!begin("preview")) return;
    setMessage(undefined);
    setReceipt("");
    setError("");
    try {
      setMessage(await ctx.action(api.mail.preview, { target }));
    } catch (e) {
      setError(
        e instanceof Error
          ? errorText(e.message)
          : t("Email preview unavailable."),
      );
    } finally {
      finish();
    }
  }

  async function send() {
    if (!message?.configured || sending || receipt || error) return;
    if (!begin("send")) return;
    try {
      const result = await ctx.action(api.mail.send, {
        target,
        confirmation: message.confirmation,
      });
      setReceipt(result.id);
    } catch (e) {
      setError(
        e instanceof Error &&
          (e.message === "Email changed. Preview again." ||
            e.message ===
              "Confirmation already used. Check Resend before sending again.")
          ? t(e.message)
          : t("Email acceptance unknown. Check Resend before sending again."),
      );
    } finally {
      finish();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (sending) return;
        setOpen(next);
        if (next) void preview();
      }}
    >
      <DialogTrigger asChild>
        <Button
          disabled={busy}
          aria-busy={pending === "preview"}
          type="button"
          variant="outline"
          size="sm"
        >
          <Mail />
          {t("Preview email")}
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={!sending}
        className="max-h-[85vh] overflow-y-auto [overflow-wrap:anywhere]"
      >
        <DialogHeader>
          <DialogTitle>{t("Preview email")}</DialogTitle>
          <DialogDescription>
            {t("Check the recipient and message before sending.")}
          </DialogDescription>
        </DialogHeader>
        {!message && !error && <LoadingRows label={t("Loading email…")} />}
        {message && (
          <div className="grid min-w-0 gap-2 text-sm">
            {message.configured && (
              <p>
                {t("From")} · {message.from}
              </p>
            )}
            <p>
              {t("To")} · {message.to}
            </p>
            <strong>{message.subject}</strong>
            <p className="whitespace-pre-wrap rounded-md border p-3">
              {message.body}
            </p>
            {!message.configured && (
              <p role="alert">
                {t("Configure MAIL_FROM and RESEND_API_KEY before sending.")}
              </p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        {receipt && (
          <p role="status">
            {t("Accepted by Resend. Delivery pending.")} · {receipt}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={sending}
            onClick={() => setOpen(false)}
          >
            {t("Close")}
          </Button>
          {!receipt && !error && (
            <Button
              type="button"
              disabled={!message?.configured || sending}
              aria-busy={sending}
              onClick={send}
            >
              {t(sending ? "Sending email…" : "Confirm and send email")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
