import { api } from "../arcubase/_generated/api";
import {
  Action,
  Badge,
  Link,
  List,
  minor,
  type Context,
  type Panel,
} from "./ui";

export function People({
  data,
  open,
  page,
  money,
  run,
}: Context & { page: string }) {
  if (page === "Finance") {
    const entries = [
      ...data.walletTopUps.map((t) => ({
        ...t,
        kind: "topUp" as const,
        reference: data.customers.find((c) =>
          data.wallets.some(
            (w) => w._id === t.walletId && w.customerId === c._id,
          ),
        )?.email,
      })),
      ...data.orderTransactions.map((t) => ({
        ...t,
        reference: data.orders.find((o) =>
          data.payments.some(
            (p) => p._id === t.paymentId && p.orderId === o._id,
          ),
        )?.number,
      })),
    ].sort(
      (a, b) => Number(b.status === "pending") - Number(a.status === "pending"),
    );
    return (
      <List
        name="transactions"
        rows={entries}
        terms={(r) =>
          [
            r.reference,
            r.requestKey,
            r.kind,
            r.status,
            r.provider,
            r.externalId,
          ].join(" ")
        }
        headers={["Reference", "Type", "Amount", "Status", "Reconciliation"]}
        render={(t) => (
          <tr key={t._id}>
            <td>
              {t.reference}
              <small className="key">{t.requestKey}</small>
            </td>
            <td>
              {t.kind} · {t.provider}
            </td>
            <td>{money(t.amountMinor)}</td>
            <td>
              <Badge text={t.status} />
            </td>
            <td>
              {t.provider === "manual" && t.status === "pending" ? (
                <details>
                  <summary>Reconcile</summary>
                  <Action
                    label="Record result"
                    submit={(v) =>
                      run(api.payments.resolve, {
                        provider: "manual",
                        kind: t.kind,
                        operationKey: t.requestKey,
                        amountMinor: t.amountMinor,
                        currency: data.shops[0].currency,
                        status:
                          v("status") === "succeeded" ? "succeeded" : "failed",
                        externalId: v("ref"),
                      })
                    }
                  >
                    <label>
                      External receipt ID
                      <input name="ref" required />
                    </label>
                    <label>
                      Result
                      <select name="status" required defaultValue="">
                        <option value="">Select result</option>
                        <option value="succeeded">Succeeded</option>
                        <option value="failed">Failed</option>
                      </select>
                    </label>
                    <label className="check">
                      <input required type="checkbox" />I verified the receipt
                      and amount
                    </label>
                  </Action>
                </details>
              ) : (
                (t.externalId ?? "—")
              )}
            </td>
          </tr>
        )}
      />
    );
  }
  if (page === "Support")
    return (
      <List
        name="tickets"
        rows={data.supportTickets}
        terms={(t) => t.subject + " " + t.body}
        headers={["Subject", "Status", "Order", "Replies"]}
        render={(t) => (
          <tr key={t._id}>
            <td>
              <Link onClick={() => open({ view: "ticket", id: t._id })}>
                {t.subject}
              </Link>
            </td>
            <td>
              <Badge text={t.status} />
            </td>
            <td>
              {data.orders.find((o) => o._id === t.orderId)?.number ?? "—"}
            </td>
            <td>
              {data.ticketReplies.filter((r) => r.ticketId === t._id).length}
            </td>
          </tr>
        )}
      />
    );
  return (
    <List
      name="customers"
      rows={data.customers}
      terms={(c) => c.displayName + " " + c.email}
      headers={["Customer", "Email", "Orders", "Wallet balance", "Held"]}
      render={(c) => {
        const wallet = data.wallets.find((w) => w.customerId === c._id);
        return (
          <tr key={c._id}>
            <td>
              <Link onClick={() => open({ view: "customer", id: c._id })}>
                {c.displayName}
              </Link>
            </td>
            <td>{c.email}</td>
            <td>{data.orders.filter((o) => o.customerId === c._id).length}</td>
            <td>{money(wallet?.balanceMinor ?? 0n)}</td>
            <td>{money(wallet?.heldMinor ?? 0n)}</td>
          </tr>
        );
      }}
    />
  );
}
export function Person({
  data,
  panel,
  run,
  money,
  open,
}: Context & { panel: Panel }) {
  if (panel.view === "ticket") {
    const t = data.supportTickets.find((t) => t._id === panel.id)!;
    const order = data.orders.find((o) => o._id === t.orderId);
    return (
      <>
        <h3>{t.subject}</h3>
        <p>{t.body}</p>
        {order && (
          <Link onClick={() => open({ view: "order", id: order._id })}>
            {order.number}
          </Link>
        )}
        {data.ticketReplies
          .filter((r) => r.ticketId === t._id)
          .map((r) => (
            <p key={r._id}>
              <b>{r.visibleToCustomer ? "Reply" : "Internal note"}</b> ·{" "}
              {r.body}
            </p>
          ))}
        {t.status === "open" && (
          <Action
            label="Save reply"
            submit={(v) =>
              run(api.admin.reply, {
                ticketId: t._id,
                body: v("body"),
                visibleToCustomer: !!v("visible"),
              })
            }
          >
            <label>
              Reply
              <textarea name="body" required />
            </label>
            <label className="check">
              <input type="checkbox" name="visible" />
              Visible to customer
            </label>
          </Action>
        )}
      </>
    );
  }
  if (panel.view !== "customer") return null;
  const customer = data.customers.find((c) => c._id === panel.id)!;
  const wallet = data.wallets.find((w) => w.customerId === customer._id);
  return (
    <>
      <h3>{customer.displayName}</h3>
      <p>{customer.email}</p>
      {wallet && (
        <>
          <div className="summary">
            <p>
              Available <b>{money(wallet.balanceMinor - wallet.heldMinor)}</b>
            </p>
            <p>
              Held <b>{money(wallet.heldMinor)}</b>
            </p>
          </div>
          <details>
            <summary>Freeze funds</summary>
            <Action
              label="Freeze funds"
              submit={(v, requestKey) =>
                run(api.service.freeze, {
                  customerId: customer._id,
                  requestKey,
                  amountMinor: minor(v("amount")),
                  reason: v("reason"),
                })
              }
            >
              <label>
                Amount
                <input
                  required
                  name="amount"
                  type="number"
                  min=".01"
                  step=".01"
                />
              </label>
              <label>
                Reason
                <input required name="reason" />
              </label>
            </Action>
          </details>
          {data.walletHolds
            .filter(
              (h) =>
                h.walletId === wallet._id &&
                h.status === "active" &&
                h.kind === "manual",
            )
            .map((h) => (
              <details key={h._id}>
                <summary>Release {money(h.amountMinor)}</summary>
                <Action
                  label="Release funds"
                  submit={(v, requestKey) =>
                    run(api.service.release, {
                      customerId: customer._id,
                      requestKey,
                      holdId: h._id,
                      reason: v("reason"),
                    })
                  }
                >
                  <label>
                    Reason
                    <input required name="reason" />
                  </label>
                </Action>
              </details>
            ))}
          <h3>Wallet activity</h3>
          {data.walletEntries
            .filter((e) => e.walletId === wallet._id)
            .sort((a, b) => Number(b.sequence - a.sequence))
            .map((e) => (
              <p key={e._id}>
                #{e.sequence} · {e.kind} · {money(e.deltaMinor)} · Balance{" "}
                {money(e.afterMinor)}
              </p>
            ))}
        </>
      )}
      <h3>Orders</h3>
      {data.orders
        .filter((o) => o.customerId === customer._id)
        .map((o) => (
          <Link key={o._id} onClick={() => open({ view: "order", id: o._id })}>
            {o.number} · {money(o.totalMinor)}
          </Link>
        ))}
    </>
  );
}
