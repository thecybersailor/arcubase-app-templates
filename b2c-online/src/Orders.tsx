import { useState } from "react";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Badge,
  Link,
  List,
  Table,
  minor,
  date,
  decimal,
  type Context,
  type Snapshot,
  type Doc,
} from "./ui";

type Order = Doc<"orders">;
export function fulfillment(data: Snapshot, o: Order) {
  const jobs = data.fulfillmentOrders.filter((f) => f.orderId === o._id);
  if (o.status === "cancelled") return "cancelled";
  if (jobs.some((f) => f.status === "open")) return "Ready to ship";
  if (jobs.length && jobs.every((f) => f.status === "closed"))
    return "fulfilled";
  return "On hold";
}

export function OrderList({
  orders,
  compact,
  data,
  open,
  money,
}: Context & { orders: Order[]; compact?: boolean }) {
  const [status, filter] = useState("");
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
    const payments = data.payments.filter((p) => p.orderId === o._id);
    return (
      <tr key={o._id}>
        <td>
          <Link onClick={() => open({ view: "order", id: o._id })}>
            {o.number}
          </Link>
        </td>
        <td>{date(o.placedAt)}</td>
        <td>{o.shippingAddress.recipient}</td>
        {manager && <td>{money(o.totalMinor)}</td>}
        {manager && (
          <td>
            <Badge
              text={
                payments.some((p) => p.status === "succeeded")
                  ? "paid"
                  : payments.some((p) => p.status === "pending")
                    ? "pending"
                    : "unpaid"
              }
            />
          </td>
        )}
        <td>
          <Badge text={fulfillment(data, o)} />
        </td>
        <td>
          {data.orderLines
            .filter((l) => l.orderId === o._id)
            .reduce((s, l) => s + l.quantity, 0n)}
        </td>
      </tr>
    );
  };
  return compact ? (
    <Table headers={headers}>{orders.map(render)}</Table>
  ) : (
    <List
      rows={orders.filter((o) => !status || fulfillment(data, o) === status)}
      terms={(o) => [o.number, o.email, o.shippingAddress.recipient].join(" ")}
      name="orders"
      headers={headers}
      render={render}
    >
      <select
        aria-label="Fulfillment"
        value={status}
        onChange={(e) => filter(e.target.value)}
      >
        <option value="">All statuses</option>
        {["Ready to ship", "On hold", "fulfilled", "cancelled"].map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
    </List>
  );
}

export function OrderDetail(ctx: Context & { id: string }) {
  const { data, id, run, money } = ctx;
  const o = data.orders.find((o) => o._id === id)!;
  const addr = o.shippingAddress;
  const lines = data.orderLines.filter((l) => l.orderId === id);
  const jobs = data.fulfillmentOrders.filter((j) => j.orderId === id);
  const amounts = data.orderAmountItems.filter((a) => a.orderId === id);
  const paid = data.payments.some(
    (p) => p.orderId === id && p.status === "succeeded",
  );
  return (
    <>
      <h3>
        {o.number} <Badge text={fulfillment(data, o)} />
      </h3>
      <p>
        {addr.recipient} · {addr.phone}
        <br />
        {o.email}
        <br />
        {[
          addr.line1,
          addr.line2,
          addr.city,
          addr.region,
          addr.countryCode,
          addr.postalCode,
        ]
          .filter(Boolean)
          .join(", ")}
      </p>
      <div className="summary">
        {lines.map((l) => (
          <p key={l._id}>
            {l.quantity} × {l.title} · {l.sku}{" "}
            <b>
              {amounts
                .filter((a) => a.orderLineId === l._id)
                .map((a) => money(a.netMinor))}
            </b>
          </p>
        ))}
        {data.role === "manager" && (
          <>
            <p>
              Shipping <b>{money(o.shippingMinor)}</b>
            </p>
            {o.discountCode && (
              <small>
                Includes {money(o.discountMinor)} discount · {o.discountCode}
              </small>
            )}
            <p>
              Total <b>{money(o.totalMinor)}</b>
            </p>
          </>
        )}
      </div>
      {jobs.map((job) => {
        const todo = data.fulfillmentOrderLines.filter(
          (l) =>
            l.fulfillmentOrderId === job._id &&
            l.quantity > l.fulfilledQuantity,
        );
        return (
          <article key={job._id}>
            <h3>
              {data.locations.find((l) => l._id === job.locationId)?.name}{" "}
              <Badge text={job.status} />
            </h3>
            {data.fulfillments
              .filter((f) => f.fulfillmentOrderId === job._id)
              .map((f) => (
                <div key={f._id}>
                  <p>
                    {f.carrier} · {f.trackingNumber} · {date(f.shippedAt)}
                  </p>
                  {data.trackingEvents
                    .filter((t) => t.fulfillmentId === f._id)
                    .map((t) => (
                      <p key={t._id}>
                        {date(t.occurredAt)} · {t.description} {t.place}
                      </p>
                    ))}
                </div>
              ))}
            {job.status === "open" && (
              <Action
                key={todo.map((l) => l.fulfilledQuantity).join(",")}
                label="Ship items"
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
                {todo.map((l) => (
                  <label key={l._id}>
                    {lines.find((x) => x._id === l.orderLineId)?.sku} · Quantity
                    <input
                      type="number"
                      name={l._id}
                      required
                      min="0"
                      max={String(l.quantity - l.fulfilledQuantity)}
                      defaultValue={String(l.quantity - l.fulfilledQuantity)}
                    />
                  </label>
                ))}
                <div className="pair">
                  <label>
                    Carrier
                    <input required name="carrier" />
                  </label>
                  <label>
                    Tracking number
                    <input required name="tracking" />
                  </label>
                </div>
              </Action>
            )}
          </article>
        );
      })}
      {data.role === "manager" && (
        <>
          <h3>Transactions</h3>
          {data.orderTransactions
            .filter((t) =>
              data.payments.some(
                (p) => p.orderId === id && p._id === t.paymentId,
              ),
            )
            .map((t) => (
              <p key={t._id}>
                {t.kind} · {t.provider} · {money(t.amountMinor)}{" "}
                <Badge text={t.status} />
              </p>
            ))}
          {data.refunds
            .filter((r) => r.orderId === id)
            .map((r) => {
              const allocations = data.refundAllocations.filter(
                (a) => a.refundId === r._id,
              );
              const failed = allocations.filter((a) => {
                const attempts = data.orderTransactions.filter(
                  (t) => t.refundAllocationId === a._id,
                );
                return (
                  attempts.length > 0 &&
                  attempts.every((t) => t.status === "failed")
                );
              });
              return (
                <div key={r._id}>
                  <p>
                    {r.reason} · {money(r.totalMinor)} <Badge text={r.status} />
                  </p>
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
                            Failed payout · {money(a.amountMinor)} ·{" "}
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
                              run(api.payments.voidRefund, { refundId: r._id })
                            }
                          >
                            <small>
                              Release the full reserved amount of{" "}
                              {money(r.totalMinor)}.
                            </small>
                          </Action>
                        )}
                    </>
                  )}
                </div>
              );
            })}
          {paid &&
            amounts
              .filter((a) => a.netMinor > a.reservedMinor + a.refundedMinor)
              .map((a) => {
                const remaining =
                  a.netMinor - a.reservedMinor - a.refundedMinor;
                const line = lines.find((l) => l._id === a.orderLineId);
                const returns = data.returnLines.filter((r) => {
                  const f = data.fulfillmentLines.find(
                    (f) => f._id === r.fulfillmentLineId,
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
                });
                return (
                  <details key={a._id}>
                    <summary>
                      Refund {line?.sku ?? "shipping"} · {money(remaining)}{" "}
                      available
                    </summary>
                    <Action
                      label="Issue refund"
                      danger
                      submit={(v, requestKey) => {
                        const source = returns.find(
                          (r) => r._id === v("return"),
                        );
                        return run(api.service.refund, {
                          orderId: o._id,
                          reason: v("reason"),
                          requestKey,
                          lines: [
                            {
                              amountItemId: a._id,
                              ...(line
                                ? { quantity: BigInt(v("qty")) }
                                : { amountMinor: minor(v("amount")) }),
                              ...(source ? { returnLineId: source._id } : {}),
                            },
                          ],
                        });
                      }}
                    >
                      {line ? (
                        <label>
                          Quantity
                          <input
                            type="number"
                            min="1"
                            max={String(line.quantity)}
                            defaultValue="1"
                            name="qty"
                            required
                          />
                        </label>
                      ) : (
                        <label>
                          Amount
                          <input
                            type="number"
                            step=".01"
                            min=".01"
                            max={decimal(remaining)}
                            name="amount"
                            required
                          />
                        </label>
                      )}
                      {returns.length > 0 && (
                        <label>
                          Returned items
                          <select name="return">
                            <option value="">No linked return</option>
                            {returns.map((r) => (
                              <option key={r._id} value={r._id}>
                                {r.quantity} × {r.reason}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label>
                        Refund reason
                        <input name="reason" required />
                      </label>
                    </Action>
                  </details>
                );
              })}
          {o.status === "open" &&
            !jobs.some((j) =>
              data.fulfillments.some((f) => f.fulfillmentOrderId === j._id),
            ) && (
              <details>
                <summary>Cancel order</summary>
                <Action
                  label="Confirm cancellation"
                  danger
                  submit={(v, requestKey) =>
                    run(api.service.cancel, {
                      orderId: o._id,
                      reason: v("reason"),
                      requestKey,
                    })
                  }
                >
                  <label>
                    Cancellation reason
                    <input required name="reason" />
                  </label>
                  <small>
                    Releases reserved inventory and refunds eligible payments.
                  </small>
                </Action>
              </details>
            )}
        </>
      )}
    </>
  );
}

export function Returns({ data, open, run }: Context) {
  const order = (id: string) => data.orders.find((o) => o._id === id);
  return (
    <List
      rows={data.returns}
      name="returns"
      terms={(r) => order(r.orderId)?.number + " " + r.status}
      headers={["Order", "Status", "Items", "Receipt"]}
      render={(r) => (
        <tr key={r._id}>
          <td>
            <Link onClick={() => open({ view: "order", id: r.orderId })}>
              {order(r.orderId)?.number}
            </Link>
          </td>
          <td>
            <Badge text={r.status} />
          </td>
          <td>
            {data.returnLines
              .filter((l) => l.returnId === r._id)
              .map((l) => {
                const f = data.fulfillmentLines.find(
                  (x) => x._id === l.fulfillmentLineId,
                );
                const job = data.fulfillmentOrderLines.find(
                  (x) => x._id === f?.fulfillmentOrderLineId,
                );
                return (
                  <p key={l._id}>
                    {l.quantity} ×{" "}
                    {
                      data.orderLines.find((x) => x._id === job?.orderLineId)
                        ?.sku
                    }{" "}
                    · {l.reason}
                  </p>
                );
              })}
          </td>
          <td>
            {r.receivedAt ? (
              date(r.receivedAt)
            ) : r.status === "requested" ? (
              <div className="pair">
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
                    .map((line, i) => (
                      <label key={line._id}>
                        Restock · Line {i + 1} (max {line.quantity})
                        <input
                          type="number"
                          required
                          min="0"
                          max={String(line.quantity)}
                          name={line._id}
                          defaultValue="0"
                        />
                      </label>
                    ))}
                </Action>
              )
            )}
          </td>
        </tr>
      )}
    />
  );
}
