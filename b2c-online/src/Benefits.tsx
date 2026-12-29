import { usePendingAction, LoadingRows } from "./feedback";
import { useEffect, useState, type FormEvent } from "react";
import type { FunctionResult } from "arcubase/server";
import type { api } from "../arcubase/_generated/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { decimal, minor } from "./ui";

type Settings = FunctionResult<typeof api.benefits.settings>;
type Props = { call: (method: string, args: any) => Promise<any>; zh: boolean };
export function Benefits({ call, zh }: Props) {
  const t = (en: string, cn: string) => (zh ? cn : en);
  const [view, setView] = useState<Settings>();
  const { busy, pending, begin, finish } = usePendingAction();
  const [error, setError] = useState(false);
  const [message, setMessage] = useState("");

  const [count, setCount] = useState(1);
  const [kind, setKind] = useState("fixed");
  useEffect(() => {
    let active = true;
    call("benefits:settings", {}).then(
      (data: Settings) => {
        if (active) {
          setView(data);
          setCount(data.program?.tiers.length ?? 1);
        }
      },
      () => {
        if (active) setError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [call]);
  async function reload() {
    const data = await call("benefits:settings", {});
    setView(data);
    setCount(data.program?.tiers.length ?? 1);
  }
  async function submit(
    e: FormEvent<HTMLFormElement>,
    method: "configure" | "publish" | "issue",
  ) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const read = (name: string) => String(data.get(name) ?? "").trim();
    if (!begin(method)) return;
    setMessage("");
    setError(false);
    try {
      if (method === "configure") {
        await call("benefits:configure", {
          standardMinor: minor(read("standardMinor")),
          freeFromMinor: minor(read("freeFromMinor")),
          expressMinor: minor(read("expressMinor")),
          earnPerUnit: BigInt(read("earnPerUnit")),
          pointsPerUnit: BigInt(read("pointsPerUnit")),
          capPercent: BigInt(read("capPercent")),
          tiers: Array.from({ length: count }, (_, i) => ({
            name: read("tier" + i),
            fromMinor: minor(read("from" + i)),
          })),
        });
      } else if (method === "publish") {
        const expires = read("expiresAt");
        await call("benefits:publish", {
          name: read("name"),
          code: read("code"),
          audience: read("audience"),
          minimumMinor: minor(read("minimumMinor")),
          rule:
            kind === "fixed"
              ? { kind, amountMinor: minor(read("value")) }
              : { kind, basisPoints: minor(read("value")) },
          ...(expires ? { expiresAt: new Date(expires).getTime() } : {}),
        });
        form.reset();
        setKind("fixed");
      } else
        await call("benefits:issue", {
          discountId: read("discountId"),
          customerId: read("customerId"),
        });
      setMessage(
        method === "issue"
          ? t("Coupon assigned.", "优惠券已发放。")
          : method === "publish"
            ? t("Offer published.", "优惠已发布。")
            : t("Settings saved.", "设置已保存。"),
      );
      await reload();
    } catch {
      setError(true);
    } finally {
      finish();
    }
  }
  const notice = error ? (
    <p role="alert" className="text-destructive">
      {t(
        "Could not complete this request. Check the settings and try again.",
        "操作失败，请检查配置并重试。",
      )}{" "}
      <Button
        variant="link"
        aria-busy={pending === "retry"}
        disabled={busy}
        onClick={async () => {
          if (!begin("retry")) return;
          try {
            await reload();
            setError(false);
          } catch {
            setError(true);
          } finally {
            finish();
          }
        }}
      >
        {t("Refresh", "刷新")}
      </Button>
    </p>
  ) : (
    message && <p role="status">{message}</p>
  );
  if (!view) return notice || <LoadingRows />;
  const { program, currency, standardMinor, campaigns, customers } = view;
  const assigned = campaigns.filter(
    (d) =>
      d.active &&
      d.campaign?.audience === "issued" &&
      (d.campaign.expiresAt ?? Infinity) > Date.now(),
  );
  const labels = {
    first: t("First order", "登录首单"),
    claim: t("Self-claim", "顾客领取"),
    issued: t("Direct issue", "指定顾客"),
  };
  function amount(key: string, label: string, value?: bigint) {
    return (
      <label className="grid gap-1">
        {label}
        <Input
          required
          name={key}
          min="0"
          step="0.01"
          type="number"
          defaultValue={value === undefined ? "" : decimal(value)}
        />
      </label>
    );
  }
  return (
    <div className="grid min-w-0 gap-5">
      {notice}
      <Card className="pad border-0">
        <form onSubmit={(e) => submit(e, "configure")}>
          <fieldset className="grid min-w-0 gap-4" disabled={busy}>
            <h2>
              {t("Delivery", "配送费用")} · {currency}
            </h2>
            <div className="grid gap-3 md:grid-cols-3">
              {amount(
                "standardMinor",
                t("Standard", "标准配送费"),
                standardMinor,
              )}
              {amount(
                "freeFromMinor",
                t("Free standard delivery from", "折后商品满额免标准运费"),
                program?.freeFromMinor,
              )}
              {amount(
                "expressMinor",
                t("Express", "加急配送费"),
                program?.expressMinor,
              )}
            </div>
            <h2>{t("Points", "会员积分")}</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <label>
                {t("Earned per unit paid", "每实付 1 元奖励积分")}
                <Input
                  name="earnPerUnit"
                  required
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={String(program?.earnPerUnit ?? 1)}
                />
              </label>
              <label>
                {t("Points to redeem one unit", "抵扣 1 元所需积分")}
                <Input
                  name="pointsPerUnit"
                  required
                  type="number"
                  min={1}
                  defaultValue={String(program?.pointsPerUnit ?? 100)}
                />
              </label>
              <label>
                {t("Redemption cap (%)", "折后抵扣上限 (%)")}
                <Input
                  name="capPercent"
                  required
                  type="number"
                  min={0}
                  max={100}
                  defaultValue={String(program?.capPercent ?? 20)}
                />
              </label>
            </div>
            <h2>
              {t(
                "Tiers by net merchandise spend",
                "按商品累计实付划分会员等级",
              )}
            </h2>
            <small>
              {t(
                "Start at zero, then enter increasing thresholds.",
                "首级门槛为 0，后续等级门槛依次递增。",
              )}
            </small>
            {Array.from({ length: count }, (_, i) => (
              <div className="pair" key={i}>
                <label className="grid gap-1">
                  {t("Tier", "等级名称")} {i + 1}
                  <Input
                    required
                    name={"tier" + i}
                    defaultValue={program?.tiers[i]?.name}
                  />
                </label>
                {amount(
                  "from" + i,
                  t("Minimum spend", "消费门槛"),
                  program?.tiers[i]?.fromMinor ?? (i ? undefined : 0n),
                )}
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCount((n) => n + 1)}
              >
                {t("Add tier", "新增等级")}
              </Button>
              {count > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCount((n) => n - 1)}
                >
                  {t("Remove last tier", "移除末级")}
                </Button>
              )}
              <Button
                type="submit"
                disabled={busy}
                aria-busy={pending === "configure"}
              >
                {program
                  ? t("Save settings", "保存设置")
                  : t("Enable membership", "开启会员权益")}
              </Button>
            </div>
          </fieldset>
        </form>
      </Card>
      {program && (
        <>
          <Card className="pad border-0">
            <h2>{t("Coupons and first-order offers", "优惠券与首单优惠")}</h2>
            {campaigns.map((d) => (
              <div
                className="flex flex-wrap justify-between gap-2 border-b py-2"
                key={d._id}
              >
                <div>
                  <strong>{d.campaign!.name}</strong> · {d.code}
                  <small className="block">
                    {labels[d.campaign!.audience]} · {t("From", "满")}{" "}
                    {decimal(d.campaign!.minimumMinor)} {currency}
                  </small>
                </div>
                <div>
                  {d.rule.kind === "fixed"
                    ? decimal(d.rule.amountMinor) + " " + currency
                    : decimal(d.rule.basisPoints) + "%"}{" "}
                  {t("off", "优惠")}
                  <small className="block">
                    {!d.active
                      ? t("Disabled", "已停用")
                      : d.campaign!.expiresAt === undefined
                        ? t("No expiry", "长期有效")
                        : t("Expires ", "失效时间 ") +
                          new Date(d.campaign!.expiresAt!).toLocaleString(
                            zh ? "zh-CN" : "en-US",
                          )}
                  </small>
                </div>
              </div>
            ))}
            <form onSubmit={(e) => submit(e, "publish")}>
              <fieldset disabled={busy} className="grid min-w-0 gap-4">
                <div className="pair">
                  <label>
                    {t("Offer name", "优惠名称")}
                    <Input required name="name" />
                  </label>
                  <label>
                    {t("Unique code", "唯一优惠码")}
                    <Input required name="code" />
                  </label>
                </div>
                <div className="pair">
                  <label className="grid gap-1">
                    {t("Eligibility", "使用资格")}
                    <NativeSelect name="audience">
                      {Object.entries(labels).map(([key, title]) => (
                        <option key={key} value={key}>
                          {title}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                  <label className="grid gap-1">
                    {t("Discount type", "优惠类型")}
                    <NativeSelect
                      value={kind}
                      onChange={(e) => setKind(e.target.value)}
                    >
                      <option value="fixed">{t("Fixed", "固定金额")}</option>
                      <option value="percentage">
                        {t("Percentage", "百分比")}
                      </option>
                    </NativeSelect>
                  </label>
                  <label className="grid gap-1">
                    {t("Amount off", "减免额度")} (
                    {kind === "fixed" ? currency : "%"})
                    <Input
                      type="number"
                      step="0.01"
                      name="value"
                      required
                      min="0.01"
                      max={kind === "percentage" ? 100 : undefined}
                    />
                  </label>
                  {amount(
                    "minimumMinor",
                    t("Minimum subtotal", "商品小计门槛"),
                    0n,
                  )}
                  <label>
                    {t("Expires at (optional)", "失效时间（选填）")}
                    <Input name="expiresAt" type="datetime-local" />
                  </label>
                </div>
                <Button
                  type="submit"
                  disabled={busy}
                  aria-busy={pending === "publish"}
                  className="justify-self-start"
                >
                  {t("Publish offer", "发布优惠")}
                </Button>
              </fieldset>
            </form>
          </Card>
          {!!assigned.length && (
            <Card className="pad border-0">
              <h2>{t("Issue a coupon", "发放优惠券")}</h2>
              <form onSubmit={(e) => submit(e, "issue")}>
                <fieldset
                  disabled={busy}
                  className="flex flex-wrap items-end gap-3"
                >
                  <label className="grid min-w-0 gap-1">
                    {t("Coupon", "优惠券")}
                    <NativeSelect name="discountId" required>
                      {assigned.map((d) => (
                        <option key={d._id} value={d._id}>
                          {d.campaign!.name} · {d.code}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                  <label className="grid min-w-0 gap-1">
                    {t("Customer", "顾客")}
                    <NativeSelect name="customerId" required defaultValue="">
                      <option value="" disabled>
                        {t("Select customer", "请选择顾客")}
                      </option>
                      {customers.map((c) => (
                        <option key={c._id} value={c._id}>
                          {c.displayName} · {c.email}
                        </option>
                      ))}
                    </NativeSelect>
                  </label>
                  <Button
                    type="submit"
                    disabled={busy}
                    aria-busy={pending === "issue"}
                  >
                    {t("Issue coupon", "确认发放")}
                  </Button>
                </fieldset>
              </form>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
