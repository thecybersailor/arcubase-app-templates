import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useI18n } from "./i18n";
import {
  Badge,
  decimal,
  minor,
  type Context,
  type Doc,
  type Snapshot,
} from "./ui";

type Value = (name: string) => string;
export function PublicNote({ prefix }: { prefix: string }) {
  const { t } = useI18n();
  return (
    <Field>
      <FieldLabel htmlFor={prefix + "-note"}>
        {t("Customer-facing note")}
      </FieldLabel>
      <Input id={prefix + "-note"} name={prefix + "-note"} />
    </Field>
  );
}
export function serviceNotes(v: Value, prefix: string) {
  const publicNote = v(prefix + "-note");
  return {
    reason: v(prefix + "-reason"),
    ...(publicNote ? { publicNote } : {}),
  };
}
export function ServiceHistory({
  data,
  actions,
}: {
  data: Snapshot;
  actions: Doc<"serviceActions">[];
}) {
  const { t, date } = useI18n();
  if (!actions.length) return null;
  return (
    <div className="grid gap-3 break-words">
      <h3>{t("Service history")}</h3>
      {actions.map((a) => {
        const staff = data.staffMembers.find((s) => s._id === a.staffId);
        const reply = data.ticketReplies.find((r) => r._id === a.replyId);
        const ticket = data.supportTickets.find(
          (x) => x._id === reply?.ticketId,
        );
        return (
          <div key={a._id}>
            <p>
              <b>
                {t(
                  (
                    {
                      freezeFunds: "Freeze funds",
                      releaseFunds: "Release funds",
                      cancelOrder: "Cancel order",
                      refundOrder: "Issue refund",
                    } as Record<string, string>
                  )[a.kind] ?? a.kind,
                )}
              </b>{" "}
              <Badge text={a.status} /> {a.errorCode}
            </p>
            <p>
              {date(a.finishedAt ?? a._creationTime)} · {t("Handled by")}{" "}
              {staff?.identity ?? a.staffId}
            </p>
            <p>
              {t("Reason")} · {a.reason}
            </p>
            {a.publicNote && (
              <p>
                {t("Customer-facing note")} · {a.publicNote}
              </p>
            )}
            {reply && (
              <p>
                <a
                  className="link"
                  href={"#Support?ticket=" + encodeURIComponent(reply.ticketId)}
                >
                  {ticket?.subject ?? t("Reply")}
                </a>{" "}
                · {t(reply.visibleToCustomer ? "Reply" : "Internal note")} ·{" "}
                {reply.body}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function canCancel(data: Snapshot, order: Doc<"orders">) {
  return (
    order.status === "open" &&
    !data.payments.some(
      (p) => p.orderId === order._id && p.status === "pending",
    ) &&
    !data.fulfillmentOrders.some(
      (job) =>
        job.orderId === order._id &&
        ((job.status !== "held" && job.status !== "open") ||
          data.fulfillments.some((f) => f.fulfillmentOrderId === job._id)),
    )
  );
}

export function refundOptions(data: Snapshot, order: Doc<"orders">) {
  if (
    !data.payments.some(
      (p) => p.orderId === order._id && p.status === "succeeded",
    )
  )
    return [];
  const history = data.refundLines.filter((l) =>
    data.refunds.some(
      (r) =>
        r.orderId === order._id && r._id === l.refundId && r.status !== "void",
    ),
  );
  return data.orderAmountItems
    .filter(
      (a) =>
        a.orderId === order._id &&
        a.netMinor > a.reservedMinor + a.refundedMinor,
    )
    .map((a) => {
      const line = data.orderLines.find((l) => l._id === a.orderLineId);
      const used = history.filter((l) => l.amountItemId === a._id);
      const remaining =
        (line?.quantity ?? 0n) -
        used.reduce((n, l) => n + (l.quantity ?? 0n), 0n);
      const returns = data.returnLines
        .filter((r) => {
          const f = data.fulfillmentLines.find(
            (x) => x._id === r.fulfillmentLineId,
          );
          return (
            line &&
            data.fulfillmentOrderLines.some(
              (l) =>
                l._id === f?.fulfillmentOrderLineId &&
                l.orderLineId === line._id,
            ) &&
            data.returns.some(
              (x) => x._id === r.returnId && x.status === "received",
            )
          );
        })
        .map((r) => ({
          ...r,
          available:
            r.quantity -
            used
              .filter((l) => l.returnLineId === r._id)
              .reduce((n, l) => n + (l.quantity ?? 0n), 0n),
        }))
        .filter((r) => r.available > 0n);
      return {
        id: a._id,
        line,
        remaining,
        returns,
        amount: a.netMinor - a.reservedMinor - a.refundedMinor,
      };
    })
    .filter((x) => (x.line ? x.remaining > 0n : true));
}
type Options = ReturnType<typeof refundOptions>;
export function refundLines(options: Options, v: Value) {
  const lines = options
    .filter((x) => v("include-" + x.id))
    .map(({ id, line, returns }) => {
      const source = returns.find((r) => r._id === v("return-" + id));
      return {
        amountItemId: id,
        ...(line
          ? { quantity: BigInt(v("qty-" + id)) }
          : { amountMinor: minor(v("amount-" + id)) }),
        ...(source ? { returnLineId: source._id } : {}),
      };
    });
  if (!lines.length) throw Error("Select at least one refund item.");
  return lines;
}
export function RefundFields({
  options,
  money,
}: {
  options: Options;
  money: Context["money"];
}) {
  return options.map((x) => (
    <RefundItem
      key={x.id}
      option={x}
      money={money}
      onlyItem={options.length === 1}
    />
  ));
}
function RefundItem({
  option,
  money,
  onlyItem,
}: {
  option: Options[number];
  money: Context["money"];
  onlyItem: boolean;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState(onlyItem);
  const [source, setSource] = useState("");
  const { id, line, returns, amount, remaining } = option;
  const limit = returns.find((r) => r._id === source)?.available ?? remaining;
  return (
    <div className="grid gap-2">
      <Field orientation="horizontal">
        <Checkbox
          id={"include-" + id}
          name={"include-" + id}
          checked={selected}
          onCheckedChange={(checked) => setSelected(checked === true)}
        />
        <FieldLabel htmlFor={"include-" + id}>
          {t("Refund {item} · {amount} available", {
            item: line?.sku ?? t("shipping"),
            amount: money(amount),
          })}
        </FieldLabel>
      </Field>
      {selected && (
        <>
          {line ? (
            <Field>
              <FieldLabel htmlFor={"qty-" + id}>{t("Quantity")}</FieldLabel>
              <Input
                id={"qty-" + id}
                name={"qty-" + id}
                type="number"
                min="1"
                max={String(limit < remaining ? limit : remaining)}
                defaultValue="1"
                required
              />
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor={"amount-" + id}>{t("Amount")}</FieldLabel>
              <Input
                id={"amount-" + id}
                name={"amount-" + id}
                type="number"
                min=".01"
                step=".01"
                max={decimal(amount)}
                required
              />
            </Field>
          )}
          {returns.length > 0 && (
            <Field>
              <FieldLabel htmlFor={"return-" + id}>
                {t("Returned items")}
              </FieldLabel>
              <NativeSelect
                id={"return-" + id}
                name={"return-" + id}
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <NativeSelectOption value="">
                  {t("No linked return")}
                </NativeSelectOption>
                {returns.map((r) => (
                  <NativeSelectOption key={r._id} value={r._id}>
                    {r.available} × {r.reason} · {r._id}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          )}
        </>
      )}
    </div>
  );
}
