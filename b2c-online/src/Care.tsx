import { usePendingAction, LoadingRows } from "./feedback";
import { useEffect, useRef, useState } from "react";
import type { FunctionResult } from "arcubase/server";
import type { api } from "../arcubase/_generated/api";
import { readAttachment } from "../attachments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { decimal } from "./ui";
import { orderHref } from "./navigation";
import "./care.css";

type Props = {
  section: "reviews" | "invoices";
  zh: boolean;
  call: (method: string, args: any) => Promise<any>;
};
type Data = FunctionResult<typeof api.care.manage>;
export function Care({ call, section, zh }: Props) {
  const [data, setData] = useState<Data>();
  const { busy, pending, begin, finish } = usePendingAction();
  const [error, setError] = useState(false);
  const [offline, setOffline] = useState(false);
  const version = useRef(0);
  const t = (en: string, cn: string) => (zh ? cn : en);
  const status = {
    pending: t("Pending", "待审核"),
    approved: t("Approved", "待开票"),
    issued: t("Issued", "已开票"),
    rejected: t("Declined", "已拒绝"),
  };
  async function load() {
    const current = ++version.current;
    try {
      const next = await call("care.manage", { section });
      if (current === version.current) {
        setData(next);
        setOffline(false);
      }
    } catch {
      if (current === version.current) setOffline(true);
    }
  }
  useEffect(() => {
    setData(undefined);
    setError(false);
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 10000);
    return () => {
      version.current++;
      clearInterval(timer);
    };
  }, [section]);
  async function run(key: string, action?: () => Promise<unknown>) {
    if (!begin(key)) return;
    setError(false);

    try {
      if (action) await action();
      await load();
    } catch {
      setError(true);
    } finally {
      finish();
    }
  }
  return (
    <div className="merchant-care">
      {offline && (
        <button
          type="button"
          aria-busy={pending === "retry"}
          disabled={busy}
          onClick={() => void run("retry")}
        >
          {t("Could not refresh. Retry", "刷新失败，重试")}
        </button>
      )}
      {error && (
        <p role="alert">
          {t(
            "Could not complete this action. Check the order amount, details and file format.",
            "操作未完成，请核对订单金额、填写内容和文件格式。",
          )}
        </p>
      )}
      {!data && !offline && <LoadingRows />}
      {data && !data[section].length && (
        <p>
          {section === "reviews"
            ? t("No customer reviews yet.", "暂无顾客评价。")
            : t("No invoice requests yet.", "暂无开票申请。")}
        </p>
      )}
      {data?.reviews.map((r) => (
        <article key={r._id}>
          <div>
            <strong>{r.title}</strong>
            <a href={orderHref(r.orderId)}>{t("View order", "查看订单")}</a>
          </div>
          <small>
            {"★".repeat(r.rating)}
            {"☆".repeat(5 - r.rating)} ·{" "}
            {new Date(r._creationTime).toLocaleDateString(
              zh ? "zh-CN" : "en-US",
            )}
          </small>
          <p>{r.body}</p>
          {r.photo && (
            <img src={r.photo.data} alt={t("Review photo", "评价图片")} />
          )}
          {r.reply ? (
            <p>
              <strong>{t("Store reply", "商家回复")} · </strong>
              {r.reply}
            </p>
          ) : (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const reply = String(
                  new FormData(event.currentTarget).get("reply"),
                ).trim();
                void run("reply" + r._id, () =>
                  call("care.replyReview", { reviewId: r._id, reply }),
                );
              }}
            >
              <Textarea
                aria-label={t("Public reply", "公开回复")}
                placeholder={t("Public reply", "公开回复")}
                required
                name="reply"
              />
              <Button disabled={busy} aria-busy={pending === "reply" + r._id}>
                {t("Publish reply", "发布回复")}
              </Button>
            </form>
          )}
        </article>
      ))}
      {data?.invoices.map((i) => (
        <article key={i._id}>
          <div>
            <a href={orderHref(i.orderId)}>{i.orderNumber}</a>
            <strong>
              {i.currency} {decimal(i.amountMinor)}
            </strong>
            <span>{status[i.status]}</span>
          </div>
          <p>
            <strong>{i.profile.title}</strong> ·{" "}
            {i.profile.kind === "personal"
              ? t("Personal", "个人")
              : t("Company", "企业")}{" "}
            {i.profile.taxId}
          </p>
          {i.reason && (
            <p>
              {t("Reason", "原因")} · {i.reason}
            </p>
          )}
          {i.status === "pending" && (
            <Button
              disabled={busy}
              aria-busy={pending === "approve" + i._id}
              onClick={() =>
                void run("approve" + i._id, () =>
                  call("care.decideInvoice", {
                    invoiceId: i._id,
                    approve: true,
                  }),
                )
              }
            >
              {t("Approve request", "批准开票")}
            </Button>
          )}
          {i.status === "approved" && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const fields = new FormData(event.currentTarget);
                void run("issue" + i._id, async () =>
                  call("care.issueInvoice", {
                    invoiceId: i._id,
                    number: String(fields.get("number")).trim(),
                    file: await readAttachment(
                      fields.get("file") as File,
                      "invoice",
                    ),
                  }),
                );
              }}
            >
              <label>
                {t("Invoice number", "发票号码")}
                <Input name="number" required />
              </label>
              <label>
                {t("Invoice PDF · up to 390 KB", "发票 PDF · 最大 390 KB")}
                <Input
                  name="file"
                  type="file"
                  required
                  accept="application/pdf"
                />
              </label>
              <Button disabled={busy} aria-busy={pending === "issue" + i._id}>
                {t("Issue invoice", "上传并开票")}
              </Button>
            </form>
          )}
          {(i.status === "approved" || i.status === "pending") && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const reason = String(
                  new FormData(event.currentTarget).get("reason"),
                ).trim();
                void run("decline" + i._id, () =>
                  call("care.decideInvoice", {
                    invoiceId: i._id,
                    approve: false,
                    reason,
                  }),
                );
              }}
            >
              <Input
                name="reason"
                required
                aria-label={t("Reason for declining", "拒绝原因")}
                placeholder={t("Reason for declining", "拒绝原因")}
              />
              <Button
                variant="outline"
                disabled={busy}
                aria-busy={pending === "decline" + i._id}
              >
                {t("Decline", "拒绝")}
              </Button>
            </form>
          )}
          {i.status === "issued" && (
            <Button
              variant="outline"
              disabled={busy}
              aria-busy={pending === "file" + i._id}
              onClick={() =>
                void run("file" + i._id, async () => {
                  const file = await call("care.invoiceFile", {
                    invoiceId: i._id,
                    merchant: true,
                  });
                  const link = document.createElement("a");
                  link.download = file.name;
                  link.href = file.data;
                  link.click();
                })
              }
            >
              {t("Download PDF", "下载 PDF")} · {i.number}
            </Button>
          )}
        </article>
      ))}
    </div>
  );
}
