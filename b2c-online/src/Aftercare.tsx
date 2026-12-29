import { usePendingAction, LoadingRows } from "./feedback";
import { useEffect, useState } from "react";
import type { FunctionResult } from "arcubase/server";
import type { api } from "../arcubase/_generated/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { orderHref } from "./navigation";
import "./aftercare.css";

type Props = { call: (method: string, args: any) => Promise<any>; zh: boolean };
type Data = FunctionResult<typeof api.orders.aftercare>;

export function Aftercare({ call, zh }: Props) {
  const [data, setData] = useState<Data>();
  const { busy, pending, begin, finish } = usePendingAction();
  const [message, setMessage] = useState("");
  const t = (en: string, cn: string) => (zh ? cn : en);
  async function load(key = "refresh", action?: () => Promise<unknown>) {
    if (!begin(key)) return;
    setMessage("");
    try {
      if (action) await action();
      setData(await call("orders.aftercare", {}));
      if (action) setMessage(t("Saved.", "已保存。"));
    } catch {
      setMessage(
        t(
          "Refresh to check the latest order and refund status.",
          "请刷新并核对最新订单及退款状态。",
        ),
      );
    } finally {
      finish();
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (!data && !message) return <LoadingRows />;
  return (
    <div className="aftercare-page">
      <div className="aftercare-row">
        <h2>
          {t("Refund requests", "仅退款审核")}{" "}
          {data && "(" + data.requests.length + ")"}
        </h2>
        <Button
          variant="outline"
          disabled={busy}
          aria-busy={pending === "refresh"}
          onClick={() => void load()}
        >
          {t("Refresh", "刷新")}
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {data && (
        <>
          {!data.requests.length && (
            <Card>
              {t(
                "No refund requests awaiting review.",
                "暂无待审核的仅退款申请。",
              )}
            </Card>
          )}
          {data.requests.map((request) => {
            const amount = request.amountMinor
              ? new Intl.NumberFormat(zh ? "zh-CN" : "en-US", {
                  style: "currency",
                  currency: request.currency,
                  minimumFractionDigits: 2,
                }).format(Number(request.amountMinor) / 100)
              : undefined;
            const decide = (approve: boolean) => {
              if (
                !approve ||
                window.confirm(
                  t("Issue a refund of ", "确认按原支付方式退款 ") +
                    amount +
                    "?",
                )
              )
                void load(request._id + String(approve), () =>
                  call("orders.decideClaim", { claimId: request._id, approve }),
                );
            };
            return (
              <Card key={request._id}>
                <div className="aftercare-row">
                  <a className="link" href={orderHref(request.orderId)}>
                    {request.number}
                  </a>
                  <strong>
                    {amount ?? t("No refundable balance", "无可退余额")}
                  </strong>
                </div>
                <p>
                  {request.line
                    ? request.title +
                      " · " +
                      request.sku +
                      " × " +
                      request.line.quantity
                    : t(
                        "Full refund and cancellation. Shipping is paused.",
                        "整单取消并退款，已暂停发货。",
                      )}
                </p>
                <p>{request.reason}</p>
                {request.evidence && (
                  <details>
                    <summary>
                      {t("View photo", "查看凭证")} · {request.evidence.name}
                    </summary>
                    <img
                      src={request.evidence.data}
                      alt={request.evidence.name}
                    />
                  </details>
                )}
                <div className="aftercare-actions">
                  <Button
                    disabled={busy}
                    variant="outline"
                    aria-busy={pending === request._id + "false"}
                    onClick={() => decide(false)}
                  >
                    {t("Decline", "拒绝")}
                  </Button>
                  <Button
                    disabled={busy || !amount}
                    aria-busy={pending === request._id + "true"}
                    onClick={() => decide(true)}
                  >
                    {t("Approve refund", "同意退款")}
                  </Button>
                </div>
              </Card>
            );
          })}
          <Card>
            <h2>{t("Automatic receipt confirmation", "自动确认收货")}</h2>
            <p>
              {t(
                "Applies to new shipments. Enter 0 to disable. Pickup is confirmed at handover.",
                "适用于之后发出的包裹，填 0 关闭。自提订单在交付时确认收货。",
              )}
            </p>
            <form
              className="aftercare-actions"
              onSubmit={(e) => {
                e.preventDefault();
                const days = BigInt(
                  String(new FormData(e.currentTarget).get("days")),
                );
                void load("save", () =>
                  call("orders.configureReceipt", { days }),
                );
              }}
            >
              <label>
                {t("Days after dispatch", "发货后天数")}
                <Input
                  key={String(data.days)}
                  name="days"
                  required
                  type="number"
                  min="0"
                  max="365"
                  defaultValue={String(data.days)}
                />
              </label>
              <Button
                aria-busy={pending === "save"}
                disabled={busy}
                type="submit"
              >
                {t("Save", "保存")}
              </Button>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
