import { MailButton } from "./Mail";
import { readyQuantity } from "./lib/printing";
import { PrintButton } from "./Print";
import { TagEditor, TagFilter, matchesTags } from "./Tags";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { TableRow, TableCell } from "@/components/ui/table";
import { useI18n } from "./i18n";
import { MapPin, Package, Truck } from "lucide-react";
import { orderHref, productHref, queryParam, setParam } from "./navigation";
import "./orders.css";
import { publicMediaUrl } from "./lib/media";
import {
  ServiceHistory,
  PublicNote,
  serviceNotes,
  RefundFields,
  refundOptions,
  refundLines,
  canCancel,
} from "./ServiceActions";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Disclosure,
  Badge,
  DetailHeader,
  Neighbors,
  StatusViews,
  Photo,
  List,
  Table,
  type Context,
  type Snapshot,
  type Doc,
} from "./ui";

type Order = Snapshot["orders"][number];

export function fulfillment(data: Snapshot, o: Order) {
  const jobs = data.fulfillmentOrders.filter((f) => f.orderId === o._id);
  if (o.status === "cancelled") return "cancelled";
  const open = jobs.filter((job) => job.status === "open");
  if (open.length) {
    const ready = open.filter((job) =>
      data.fulfillmentOrderLines.some(
        (line) =>
          line.fulfillmentOrderId === job._id && readyQuantity(data, line) > 0n,
      ),
    );
    if (!ready.length) return "Awaiting stock";
    return ready.some((job) => job.mode !== "none" && job.mode !== "pickup")
      ? "Ready to ship"
      : "Ready to fulfill";
  }
  if (jobs.length && jobs.every((f) => f.status === "closed"))
    return "fulfilled";
  return "On hold";
}

function paymentStatus(data: Snapshot, order: Order) {
  const payments = data.payments.filter((p) => p.orderId === order._id);
  if (!payments.some((p) => p.status === "succeeded"))
    return payments.some((p) => p.status === "pending")
      ? "Payment pending"
      : "Unpaid";
  const refunded = data.orderAmountItems
    .filter((a) => a.orderId === order._id)
    .reduce((sum, a) => sum + a.refundedMinor, 0n);
  if (refunded > 0n)
    return refunded === order.totalMinor ? "Refunded" : "Partially refunded";
  return "Paid";
}

export function pendingReturn(r: Doc<"returns">) {
  return r.status === "requested" || r.status === "approved";
}

export function OrderList({
  orders,
  compact,
  run,
  data,
  money,
}: Context & { orders: Order[]; compact?: boolean }) {
  const { date } = useI18n();
  const statuses = [
    "Ready to ship",
    "Ready to fulfill",
    "Awaiting stock",
    "On hold",
    "fulfilled",
    "cancelled",
  ];
  const value = queryParam("status");
  const status = !compact && statuses.includes(value) ? value : "";
  const itemCount = (o: Order) =>
    data.orderLines
      .filter((l) => l.orderId === o._id)
      .reduce((s, l) => s + l.quantity, 0n);
  const manager = data.role === "manager";
  const headers = [
    "Order",
    "Date",
    "Customer",
    ...(manager ? ["Total", "Payment"] : []),
    "Fulfillment",
    "Items",
  ];
  const render = (o: Order) => {
    return (
      <TableRow key={o._id}>
        <TableCell>
          <a className="link" href={orderHref(o._id)}>
            {o.number}
          </a>
          {!compact &&
            o.tags?.map((tag) => (
              <span
                className="ml-1 rounded bg-stone-100 px-1 text-xs"
                key={tag}
              >
                {tag}
              </span>
            ))}
        </TableCell>
        <TableCell>{date(o.placedAt)}</TableCell>
        <TableCell>{o.shippingAddress.recipient}</TableCell>
        {manager && <TableCell>{money(o.totalMinor, o.currency)}</TableCell>}
        {manager && (
          <TableCell>
            <Badge text={paymentStatus(data, o)} />
          </TableCell>
        )}
        <TableCell>
          <Badge text={fulfillment(data, o)} />
        </TableCell>
        <TableCell>{itemCount(o)}</TableCell>
      </TableRow>
    );
  };
  return compact ? (
    <Table headers={headers}>{orders.map(render)}</Table>
  ) : (
    <List
      rows={orders.filter(
        (o) =>
          (!manager || matchesTags(o.tags)) &&
          (!status || fulfillment(data, o) === status),
      )}
      bulk={
        manager
          ? (ids) => (
              <>
                <PrintButton
                  data={data}
                  orders={orders.filter((o) => ids.includes(o._id))}
                />
                <TagEditor
                  data={data}
                  run={run}
                  system="orders"
                  ids={ids}
                  tags={
                    ids.length === 1
                      ? orders.find((o) => o._id === ids[0])?.tags
                      : undefined
                  }
                />
              </>
            )
          : undefined
      }
      terms={(o) => [o.number, o.email, o.shippingAddress.recipient].join(" ")}
      name="orders"
      selectLabel={(o) => o.number}
      sorts={{
        Order: (o) => o.number,
        Date: (o) => o.placedAt,
        Customer: (o) => o.shippingAddress.recipient,
        Total: (o) => o.totalMinor,
        Payment: (o) => paymentStatus(data, o),
        Fulfillment: (o) => fulfillment(data, o),
        Items: itemCount,
      }}
      headers={headers}
      render={render}
    >
      {manager && <TagFilter data={data} system="orders" />}
      <StatusViews name="Fulfillment" values={statuses} />
    </List>
  );
}

export function OrderDetail(ctx: Context & { id: string }) {
  const { t, date, locale } = useI18n();
  const { data, id, run } = ctx;
  const o = data.orders.find((o) => o._id === id);
  if (!o)
    return (
      <div className="detail-page">
        <DetailHeader parent="Orders" title={t("Order unavailable")} />
        <h1>{t("Order unavailable")}</h1>
        <p>
          {t("This order could not be found or you don't have access to it.")}
        </p>
      </div>
    );
  const manager = data.role === "manager";
  const money = (amount: bigint) => ctx.money(amount, o.currency);
  const addr = o.shippingAddress;
  const lines = data.orderLines.filter((l) => l.orderId === id);
  const jobs = data.fulfillmentOrders.filter((j) => j.orderId === id);
  const amounts = manager
    ? data.orderAmountItems.filter((a) => a.orderId === id)
    : [];
  const payments = manager ? data.payments.filter((p) => p.orderId === id) : [];
  const transactions = data.orderTransactions.filter((t) =>
    payments.some((p) => p._id === t.paymentId),
  );
  const shipments = data.fulfillments.filter((f) =>
    jobs.some((j) => j._id === f.fulfillmentOrderId),
  );
  function shipmentLabel(f: Doc<"fulfillments">) {
    const job = jobs.find((j) => j._id === f.fulfillmentOrderId);
    if (job?.mode === "pickup") return t("Collected in store");
    if (job?.mode === "none") return t("Fulfillment confirmed");
    return (
      t("Shipped with {carrier}", { carrier: f.carrier }) +
      " · " +
      f.trackingNumber
    );
  }
  const timeline = [
    { time: o.placedAt, label: t("Order placed") },
    ...transactions.flatMap((transaction) =>
      transaction.resolvedAt
        ? [
            {
              time: transaction.resolvedAt,
              label:
                t(
                  transaction.kind === "sale"
                    ? "Payment {status}"
                    : "Refund {status}",
                  { status: t(transaction.status) },
                ) +
                " · " +
                money(transaction.amountMinor),
            },
          ]
        : [],
    ),
    ...shipments.map((f) => ({
      time: f.shippedAt,
      label: shipmentLabel(f),
    })),
    ...data.trackingEvents
      .filter((e) => shipments.some((f) => f._id === e.fulfillmentId))
      .map((e) => ({
        time: e.occurredAt,
        label: [t(trackingLabels[e.status]), e.description, e.place]
          .filter(Boolean)
          .join(" · "),
      })),
  ].sort((a, b) => b.time - a.time);

  function renderLine(line: Doc<"orderLines">, quantity: bigint) {
    const variant = data.productVariants.find((v) => v._id === line.variantId);
    const product = data.products.find((p) => p._id === variant?.productId);
    const amount = amounts.find((a) => a.orderLineId === line._id);
    return (
      <div key={line._id} className="order-line">
        {variant?.imageUrl ? (
          <img
            className="photo"
            src={publicMediaUrl(variant.imageUrl)}
            alt=""
          />
        ) : (
          <Photo product={product} />
        )}
        <div>
          {variant && product ? (
            <a className="link" href={productHref(product._id, variant._id)}>
              {line.title}
            </a>
          ) : (
            <strong>{line.title}</strong>
          )}
          <small>
            {[
              ...line.selectedOptions.map((x) => x.name + ": " + x.value),
              line.sku,
            ].join(" · ")}
          </small>
          {line.bundle?.map((part) => (
            <small key={part.variantId}>
              {part.sku} × {part.quantity * quantity}
            </small>
          ))}
          <small>
            {[
              line.days,
              line.weightGrams !== undefined &&
                t("{grams} g each", { grams: line.weightGrams }),
              line.origin && t("Origin {country}", { country: line.origin }),
              line.hsCode && t("HS code {code}", { code: line.hsCode }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </small>
        </div>
        <span>
          {amount ? money(amount.unitPriceMinor) + " × " : t("Qty") + " "}
          {quantity}
        </span>
        {amount && (
          <strong>
            {quantity === line.quantity ? (
              <>
                {amount.netMinor < amount.unitPriceMinor * quantity && (
                  <small>
                    <s>{money(amount.unitPriceMinor * quantity)}</s>
                  </small>
                )}
                {money(amount.netMinor)}
              </>
            ) : (
              <>
                {money(amount.unitPriceMinor * quantity)}
                <small>{t("Before discounts")}</small>
              </>
            )}
          </strong>
        )}
      </div>
    );
  }
  return (
    <div className="detail-page order-page" key={id}>
      <DetailHeader parent="Orders" title={o.number}>
        {manager && <PrintButton data={data} orders={[o]} />}
        <Neighbors
          records={[...data.orders].sort((a, b) => b.placedAt - a.placedAt)}
          id={o._id}
          href={orderHref}
          noun="order"
        />
      </DetailHeader>
      {manager ? (
        <TagEditor
          data={data}
          run={run}
          system="orders"
          ids={[o._id]}
          tags={o.tags}
        />
      ) : (
        <p>{o.tags?.join(" · ")}</p>
      )}
      <div className="detail-grid">
        <div className="detail-main">
          <div>
            <div className="order-heading">
              <h1>{o.number}</h1>
              {manager && <Badge text={paymentStatus(data, o)} />}
              <Badge text={fulfillment(data, o)} />
            </div>
            <time>{timestamp(o.placedAt, locale)}</time>
          </div>
          {!jobs.length && (
            <Card className="card">
              {lines.map((l) => renderLine(l, l.quantity))}
            </Card>
          )}
          {jobs.map((job) => {
            const local = job.mode === "pickup" || job.mode === "none";
            const assigned = data.fulfillmentOrderLines.filter(
              (l) => l.fulfillmentOrderId === job._id,
            );
            const todo = assigned
              .filter((l) => l.quantity > l.fulfilledQuantity)
              .map((line) => ({ ...line, ready: readyQuantity(data, line) }));
            return (
              <div key={job._id}>
                <h2 className="order-heading">
                  <Package size={18} />
                  {t("Fulfillment")} <Badge text={job.status} />
                  {job.status === "open" && todo.some((l) => l.ready > 0n) && (
                    <PrintButton data={data} job={job} />
                  )}
                </h2>
                <Card className="card">
                  <div className="order-location">
                    <MapPin size={16} />
                    {[
                      data.locations.find((l) => l._id === job.locationId)
                        ?.name,
                      job.mode === "pickup"
                        ? t("Store pickup")
                        : job.mode === "none"
                          ? t("No shipping required")
                          : job.service,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                  {assigned.map((a) => {
                    const line = lines.find((l) => l._id === a.orderLineId);
                    return line && renderLine(line, a.quantity);
                  })}
                  {shipments
                    .filter((f) => f.fulfillmentOrderId === job._id)
                    .map((f) => (
                      <div key={f._id} className="order-shipment">
                        <PrintButton data={data} fulfillment={f} />
                        {manager && !local && (
                          <MailButton
                            ctx={ctx}
                            target={{ kind: "shipment", id: f._id }}
                          />
                        )}
                        <p>
                          <Truck size={16} />
                          {shipmentLabel(f)} · {date(f.shippedAt)}
                        </p>
                        {data.fulfillmentLines
                          .filter((l) => l.fulfillmentId === f._id)
                          .map((l) => {
                            const assignment = assigned.find(
                              (a) => a._id === l.fulfillmentOrderLineId,
                            );
                            const line = lines.find(
                              (x) => x._id === assignment?.orderLineId,
                            );
                            return (
                              <p key={l._id}>
                                {l.quantity} × {line?.sku ?? t("Item")}
                              </p>
                            );
                          })}
                        {f.trackingState === "error" && (
                          <p>{t("Tracking error")}</p>
                        )}
                        {f.deliveredAt !== undefined && (
                          <p>
                            {t("Delivered at")}{" "}
                            {timestamp(f.deliveredAt, locale)}
                          </p>
                        )}
                        {data.trackingEvents
                          .filter((t) => t.fulfillmentId === f._id)
                          .sort((a, b) => b.occurredAt - a.occurredAt)
                          .map((e) => (
                            <p key={e._id}>
                              {timestamp(e.occurredAt, locale)} ·{" "}
                              {t(trackingLabels[e.status])} · {e.description}{" "}
                              {e.place}
                            </p>
                          ))}
                        {f.trackingProvider === "manual" &&
                          (!job.mode || job.mode === "shipping") && (
                            <TrackingForm shipment={f} run={run} />
                          )}
                      </div>
                    ))}
                  {job.status === "open" &&
                    (todo.every((l) => !l.ready) ? (
                      <p>{t("Awaiting stock")}</p>
                    ) : (
                      <Action
                        key={todo
                          .map((l) =>
                            [l._id, l.fulfilledQuantity, l.ready].join(":"),
                          )
                          .join(",")}
                        label={
                          job.mode === "pickup"
                            ? "Confirm pickup"
                            : job.mode === "none"
                              ? "Confirm fulfillment"
                              : "Ship items"
                        }
                        submit={(v, requestKey) =>
                          run(api.admin.ship, {
                            fulfillmentOrderId: job._id,
                            requestKey,
                            carrier: v("carrier"),
                            trackingNumber: v("tracking"),
                            lines: todo
                              .map((l) => ({
                                fulfillmentOrderLineId: l._id,
                                quantity: BigInt(v(l._id)),
                              }))
                              .filter((l) => l.quantity > 0n),
                          })
                        }
                      >
                        <div className="shipment-fields">
                          {todo.map((l) => (
                            <Field key={l._id}>
                              <FieldLabel
                                htmlFor={`shipment-quantity-${l._id}`}
                              >
                                {
                                  lines.find((x) => x._id === l.orderLineId)
                                    ?.sku
                                }{" "}
                                ·{" "}
                                {t("Quantity ({count} remaining)", {
                                  count: String(
                                    l.quantity - l.fulfilledQuantity,
                                  ),
                                })}
                              </FieldLabel>
                              {l.ready < l.quantity - l.fulfilledQuantity && (
                                <small>
                                  {t(
                                    "{count} on backorder. Replenish before fulfilling.",
                                    {
                                      count:
                                        l.quantity -
                                        l.fulfilledQuantity -
                                        l.ready,
                                    },
                                  )}
                                </small>
                              )}
                              <Input
                                id={`shipment-quantity-${l._id}`}
                                type="number"
                                name={l._id}
                                required
                                min="0"
                                max={String(l.ready)}
                                readOnly={!l.ready}
                                defaultValue={String(l.ready)}
                              />
                            </Field>
                          ))}
                          {!local && (
                            <>
                              <Field>
                                <FieldLabel htmlFor={`carrier-${job._id}`}>
                                  {t("Carrier")}
                                </FieldLabel>
                                <Input
                                  id={`carrier-${job._id}`}
                                  required
                                  name="carrier"
                                />
                              </Field>
                              <Field>
                                <FieldLabel htmlFor={`tracking-${job._id}`}>
                                  {t("Tracking number")}
                                </FieldLabel>
                                <Input
                                  id={`tracking-${job._id}`}
                                  required
                                  name="tracking"
                                />
                              </Field>
                            </>
                          )}
                        </div>
                      </Action>
                    ))}
                </Card>
              </div>
            );
          })}
          {manager && (
            <>
              <div>
                <h2>{t("Payment")}</h2>
                <Card className="card">
                  <div className="order-amounts">
                    <p>
                      {t("Subtotal")} <span>{money(o.itemsMinor)}</span>
                    </p>
                    {(o.discountCode || o.discountMinor > 0n) && (
                      <p>
                        {t("Discount")} {o.discountCode}
                        <span>−{money(o.discountMinor)}</span>
                      </p>
                    )}
                    <p>
                      {t("Shipping")} <span>{money(o.shippingMinor)}</span>
                    </p>
                    {!!o.taxMinor && (
                      <p>
                        {t("Tax")}
                        <span>{money(o.taxMinor)}</span>
                      </p>
                    )}
                    <p>
                      <strong>{t("Total")}</strong>
                      <strong>
                        {o.currency} {money(o.totalMinor)}
                      </strong>
                    </p>
                  </div>
                  {transactions.length > 0 && (
                    <div className="order-transactions">
                      <h3>{t("Transactions")}</h3>
                      {transactions.map((transaction) => (
                        <p key={transaction._id}>
                          {t(transaction.kind)} ·{" "}
                          {transaction.provider === "manual" ||
                          transaction.provider === "internal"
                            ? t(transaction.provider)
                            : transaction.provider}{" "}
                          · {money(transaction.amountMinor)}{" "}
                          <Badge text={transaction.status} />
                        </p>
                      ))}
                    </div>
                  )}
                </Card>
              </div>
              <ServiceHistory
                data={data}
                actions={data.serviceActions.filter((a) => a.orderId === id)}
              />
              <Refunds
                {...ctx}
                money={money}
                order={o}
                amounts={amounts}
                lines={lines}
              />
              {canCancel(data, o) && (
                <Disclosure label={t("Cancel order")}>
                  <Action
                    label="Confirm cancellation"
                    danger
                    submit={(v, requestKey) =>
                      run(api.service.cancel, {
                        orderId: o._id,
                        ...serviceNotes(v, "cancellation"),
                        requestKey,
                      })
                    }
                  >
                    <Field>
                      <FieldLabel htmlFor="cancellation-reason">
                        {t("Cancellation reason")}
                      </FieldLabel>
                      <Input
                        id="cancellation-reason"
                        required
                        name="cancellation-reason"
                      />
                    </Field>
                    <PublicNote prefix="cancellation" />
                    <small>
                      {t(
                        "Releases reserved inventory and refunds eligible payments.",
                      )}
                    </small>
                  </Action>
                </Disclosure>
              )}
            </>
          )}
        </div>
        <aside className="detail-aside">
          <div>
            <h2>{addr.recipient}</h2>
            {manager && <p>{o.email}</p>}
            <p>{addr.phone}</p>
          </div>
          {lines.some((line) => line.requiresShipping !== false) && (
            <div>
              <h2>{t("Shipping address")}</h2>
              <p>
                {addr.recipient}
                <br />
                {addr.line1}
                <br />
                {addr.line2 && (
                  <>
                    {addr.line2}
                    <br />
                  </>
                )}
                {[addr.city, addr.region, addr.postalCode]
                  .filter(Boolean)
                  .join(", ")}
                <br />
                {addr.countryCode}
              </p>
            </div>
          )}
          <div>
            <h2>{t("Timeline")}</h2>
            <ol className="order-timeline">
              {timeline.map(({ time, label }, i) => (
                <li key={i}>
                  {label}
                  <time>{timestamp(time, locale)}</time>
                </li>
              ))}
            </ol>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Refunds({
  action,
  data,
  run,
  money,
  order: o,
  amounts,
  lines,
}: Context & {
  order: Order;
  amounts: Doc<"orderAmountItems">[];
  lines: Doc<"orderLines">[];
}) {
  const { t } = useI18n();
  const refunds = data.refunds.filter((r) => r.orderId === o._id);
  const available = refundOptions(data, o);
  if (!refunds.length && !available.length) return null;
  return (
    <div>
      <h2>{t("Refunds")}</h2>
      {refunds.map((r) => {
        const allocations = data.refundAllocations.filter(
          (a) => a.refundId === r._id,
        );
        const failed = allocations.filter((a) => {
          const attempts = data.orderTransactions.filter(
            (t) => t.refundAllocationId === a._id,
          );
          return (
            attempts.length > 0 && attempts.every((t) => t.status === "failed")
          );
        });
        return (
          <div key={r._id}>
            <p>
              {r.reason} · {money(r.totalMinor)} <Badge text={r.status} />
            </p>
            {r.status === "settled" && (
              <MailButton
                ctx={{ action }}
                target={{ kind: "refund", id: r._id }}
              />
            )}
            {data.refundLines
              .filter((l) => l.refundId === r._id)
              .map((l) => {
                const item = amounts.find((a) => a._id === l.amountItemId);
                const line = lines.find((x) => x._id === item?.orderLineId);
                const source = data.returnLines.find(
                  (x) => x._id === l.returnLineId,
                );
                return (
                  <p key={l._id} className="break-words">
                    {line
                      ? String(l.quantity) + " × " + line.sku
                      : t("shipping")}{" "}
                    · {money(l.amountMinor)}{" "}
                    {source && (
                      <>
                        {" "}
                        · {t("Linked return")} · {source.reason} · {source._id}
                      </>
                    )}
                  </p>
                );
              })}
            {r.status === "reserved" && failed.length > 0 && (
              <>
                {failed.map((a) => (
                  <Action
                    key={a._id}
                    label="Retry refund"
                    submit={() =>
                      run(api.payments.retryRefund, {
                        refundAllocationId: a._id,
                      })
                    }
                  >
                    <small>
                      {t("Failed payout")} · {money(a.amountMinor)} ·{" "}
                      {
                        data.orderTransactions.find(
                          (t) => t._id === a.sourceTransactionId,
                        )?.externalId
                      }
                    </small>
                  </Action>
                ))}
                {o.status !== "cancelled" &&
                  failed.length === allocations.length && (
                    <Action
                      danger
                      label="Void refund"
                      submit={() =>
                        run(api.payments.voidRefund, {
                          refundId: r._id,
                        })
                      }
                    >
                      <small>
                        {t("Release the full reserved amount of {amount}.", {
                          amount: money(r.totalMinor),
                        })}
                      </small>
                    </Action>
                  )}
              </>
            )}
          </div>
        );
      })}
      {available.length > 0 && (
        <Disclosure
          label={t("Refund {items}", {
            items: available
              .map((x) => x.line?.sku ?? t("shipping"))
              .join(", "),
          })}
        >
          <Action
            key={available.map((x) => x.id + ":" + x.amount).join(",")}
            danger
            label="Issue refund"
            submit={(v, requestKey) =>
              run(api.service.refund, {
                orderId: o._id,
                requestKey,
                ...serviceNotes(v, "refund"),
                lines: refundLines(available, v),
              })
            }
          >
            <RefundFields options={available} money={money} />
            <Field>
              <FieldLabel htmlFor="refund-reason">
                {t("Refund reason")}
              </FieldLabel>
              <Input id="refund-reason" name="refund-reason" required />
            </Field>
            <PublicNote prefix="refund" />
          </Action>
        </Disclosure>
      )}
    </div>
  );
}

function timestamp(value: number, locale: string) {
  return new Date(value).toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function Returns({ data, run }: Context) {
  const { t, date } = useI18n();
  const pending = queryParam("status") === "pending";
  const sourceLine = (line: Doc<"returnLines">) => {
    const shipped = data.fulfillmentLines.find(
      (x) => x._id === line.fulfillmentLineId,
    );
    return data.fulfillmentOrderLines.find(
      (x) => x._id === shipped?.fulfillmentOrderLineId,
    );
  };
  const order = (id: string) => data.orders.find((o) => o._id === id);
  return (
    <List
      rows={pending ? data.returns.filter(pendingReturn) : data.returns}
      name="returns"
      sorts={{
        Order: (r) => order(r.orderId)?.number ?? "",
        Status: (r) => r.status,
        Receipt: (r) => r.receivedAt ?? 0,
      }}
      terms={(r) => order(r.orderId)?.number + " " + r.status}
      headers={["Order", "Status", "Items", "Receipt"]}
      render={(r) => (
        <TableRow key={r._id}>
          <TableCell>
            <a className="link" href={orderHref(r.orderId)}>
              {order(r.orderId)?.number ?? t("View order")}
            </a>
          </TableCell>
          <TableCell>
            <Badge text={r.status} />
          </TableCell>
          <TableCell>
            {data.returnLines
              .filter((l) => l.returnId === r._id)
              .map((l) => {
                const job = sourceLine(l);
                const item = data.orderLines.find(
                  (x) => x._id === job?.orderLineId,
                );
                return (
                  <p key={l._id}>
                    {l.quantity} × {item?.sku} · {l.reason}{" "}
                    {l.restockedQuantity !== undefined && (
                      <>
                        {" "}
                        ·{" "}
                        {t("Restocked: {count}", {
                          count: l.restockedQuantity,
                        })}
                      </>
                    )}
                    {item?.bundle?.map((part) => (
                      <small key={part.variantId}>
                        {" "}
                        · {part.sku} × {part.quantity * l.quantity}
                      </small>
                    ))}
                  </p>
                );
              })}
            {r.evidence && (
              <details>
                <summary>{r.evidence.name}</summary>
                <img
                  src={r.evidence.data}
                  alt={r.evidence.name}
                  className="max-h-72 max-w-full"
                />
              </details>
            )}
          </TableCell>
          <TableCell className="return-action">
            {r.receivedAt ? (
              date(r.receivedAt)
            ) : r.status === "requested" ? (
              <div className="return-review">
                <Action
                  label="Approve return"
                  submit={() =>
                    run(api.admin.reviewReturn, {
                      returnId: r._id,
                      approved: true,
                    })
                  }
                >
                  {null}
                </Action>
                <Action
                  label="Reject return"
                  danger
                  submit={() =>
                    run(api.admin.reviewReturn, {
                      returnId: r._id,
                      approved: false,
                    })
                  }
                >
                  {null}
                </Action>
              </div>
            ) : (
              r.status === "approved" && (
                <Action
                  label="Receive return"
                  submit={(v) =>
                    run(api.admin.receiveReturn, {
                      returnId: r._id,
                      items: data.returnLines
                        .filter((l) => l.returnId === r._id)
                        .map((l) => ({
                          returnLineId: l._id,
                          restockedQuantity: BigInt(v(l._id)),
                        })),
                    })
                  }
                >
                  {data.returnLines
                    .filter((l) => l.returnId === r._id)
                    .map((line, i) => {
                      const max = sourceLine(line)?.untracked
                        ? 0n
                        : line.quantity;
                      return (
                        <Field key={line._id}>
                          <FieldLabel htmlFor={`restock-${line._id}`}>
                            {t("Restock · Line {line} (max {count})", {
                              line: i + 1,
                              count: String(max),
                            })}
                          </FieldLabel>
                          <Input
                            id={`restock-${line._id}`}
                            type="number"
                            required
                            min="0"
                            max={String(max)}
                            readOnly={!max}
                            name={line._id}
                            defaultValue="0"
                          />
                          {!max && <small>{t("Not tracked")}</small>}
                        </Field>
                      );
                    })}
                </Action>
              )
            )}
          </TableCell>
        </TableRow>
      )}
    >
      <NativeSelect
        aria-label={t("Return status")}
        value={pending ? "pending" : ""}
        onChange={(e) => setParam("status", e.target.value)}
      >
        <NativeSelectOption value="">{t("All returns")}</NativeSelectOption>
        <NativeSelectOption value="pending">
          {t("Pending returns")}
        </NativeSelectOption>
      </NativeSelect>
    </List>
  );
}

const trackingLabels = {
  inTransit: "In transit",
  outForDelivery: "Out for delivery",
  delivered: "Delivered",
  exception: "Delivery exception",
  returned: "Returned to sender",
};
function TrackingForm({
  shipment,
  run,
}: {
  shipment: Doc<"fulfillments">;
  run: Context["run"];
}) {
  const { t } = useI18n();
  const id = shipment._id;
  const now = new Date();
  return (
    <Disclosure label={t("Add tracking event")}>
      <Action
        label="Save tracking event"
        submit={(v, eventKey) => {
          const status = Object.keys(trackingLabels).find(
            (key): key is keyof typeof trackingLabels => key === v("status"),
          );
          const occurredAt = new Date(v("time")).getTime();
          if (
            !status ||
            !Number.isFinite(occurredAt) ||
            occurredAt < shipment.shippedAt ||
            occurredAt > Date.now()
          )
            throw Error("Invalid tracking event");
          return run(api.tracking.recordManual, {
            fulfillmentId: id,
            event: {
              eventKey,
              status,
              occurredAt,
              description: v("description"),
              ...(v("place") ? { place: v("place") } : {}),
            },
          });
        }}
      >
        <Field>
          <FieldLabel htmlFor={"status-" + id}>
            {t("Tracking status")}
          </FieldLabel>
          <NativeSelect id={"status-" + id} name="status">
            {Object.entries(trackingLabels).map(([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {t(label)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor={"time-" + id}>{t("Event time")}</FieldLabel>
          <Input
            id={"time-" + id}
            name="time"
            type="datetime-local"
            step="any"
            defaultValue={new Date(
              now.getTime() - now.getTimezoneOffset() * 60000,
            )
              .toISOString()
              .slice(0, -1)}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={"description-" + id}>
            {t("Description")}
          </FieldLabel>
          <Input id={"description-" + id} name="description" required />
        </Field>
        <Field>
          <FieldLabel htmlFor={"place-" + id}>{t("Place")}</FieldLabel>
          <Input id={"place-" + id} name="place" />
        </Field>
      </Action>
    </Disclosure>
  );
}
