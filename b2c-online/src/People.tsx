import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { TableRow, TableCell } from "@/components/ui/table";
import { useI18n } from "./i18n";
import { orderHref, queryParam, setParam } from "./navigation";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Disclosure,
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
  const { t } = useI18n();
  if (page === "Finance") {
    const status = queryParam("status");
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
        order: data.orders.find((o) =>
          data.payments.some(
            (p) => p._id === t.paymentId && p.orderId === o._id,
          ),
        ),
      })),
    ].sort(
      (a, b) => Number(b.status === "pending") - Number(a.status === "pending"),
    );
    return (
      <List
        name="transactions"
        rows={entries.filter((e) => !status || e.status === status)}
        sorts={{
          Reference: (r) =>
            r.kind === "topUp" ? (r.reference ?? "") : (r.order?.number ?? ""),
          Amount: (r) => r.amountMinor,
          Type: (r) => r.kind,
          Status: (r) => r.status,
        }}
        terms={(r) =>
          [
            r.kind === "topUp" ? r.reference : r.order?.number,
            r.requestKey,
            r.kind,
            r.status,
            r.provider,
            r.externalId,
          ].join(" ")
        }
        headers={["Reference", "Type", "Amount", "Status", "Reconciliation"]}
        render={(transaction) => (
          <TableRow key={transaction._id}>
            <TableCell>
              {transaction.kind === "topUp" ? (
                transaction.reference
              ) : transaction.order ? (
                <a href={orderHref(transaction.order._id)}>
                  {transaction.order.number}
                </a>
              ) : (
                "—"
              )}
              <Disclosure className="operation-key" label={t("Request key")}>
                <small className="key">{transaction.requestKey}</small>
              </Disclosure>
            </TableCell>
            <TableCell>
              {t(transaction.kind)} ·{" "}
              {transaction.provider === "manual" ||
              transaction.provider === "internal"
                ? t(transaction.provider)
                : transaction.provider}
            </TableCell>
            <TableCell>{money(transaction.amountMinor)}</TableCell>
            <TableCell>
              <Badge text={transaction.status} />
            </TableCell>
            <TableCell>
              {transaction.provider === "manual" &&
              transaction.status === "pending" ? (
                <Disclosure label={t("Reconcile")}>
                  <Action
                    label="Record result"
                    submit={(v) =>
                      run(api.payments.resolve, {
                        provider: "manual",
                        kind: transaction.kind,
                        operationKey: transaction.requestKey,
                        amountMinor: transaction.amountMinor,
                        currency: data.shops[0].currency,
                        status:
                          v("status") === "succeeded" ? "succeeded" : "failed",
                        externalId: v("ref"),
                      })
                    }
                  >
                    <Field>
                      <FieldLabel htmlFor={`receipt-${transaction._id}`}>
                        {t("External receipt ID")}
                      </FieldLabel>
                      <Input
                        id={`receipt-${transaction._id}`}
                        name="ref"
                        required
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`result-${transaction._id}`}>
                        {t("Result")}
                      </FieldLabel>
                      <NativeSelect
                        id={`result-${transaction._id}`}
                        name="status"
                        required
                        defaultValue=""
                      >
                        <NativeSelectOption value="">
                          {t("Select result")}
                        </NativeSelectOption>
                        <NativeSelectOption value="succeeded">
                          {t("Succeeded")}
                        </NativeSelectOption>
                        <NativeSelectOption value="failed">
                          {t("Failed")}
                        </NativeSelectOption>
                      </NativeSelect>
                    </Field>
                    <Field orientation="horizontal">
                      <Checkbox id={`verified-${transaction._id}`} required />
                      <FieldLabel htmlFor={`verified-${transaction._id}`}>
                        {t("I verified the receipt and amount")}
                      </FieldLabel>
                    </Field>
                  </Action>
                </Disclosure>
              ) : (
                (transaction.externalId ?? "—")
              )}
            </TableCell>
          </TableRow>
        )}
      >
        <NativeSelect
          aria-label={t("Transaction status")}
          value={status}
          onChange={(e) => setParam("status", e.target.value)}
        >
          <NativeSelectOption value="">
            {t("All transactions")}
          </NativeSelectOption>
          <NativeSelectOption value="pending">
            {t("Pending")}
          </NativeSelectOption>
          <NativeSelectOption value="succeeded">
            {t("Succeeded")}
          </NativeSelectOption>
          <NativeSelectOption value="failed">{t("Failed")}</NativeSelectOption>
        </NativeSelect>
      </List>
    );
  }
  if (page === "Support")
    return (
      <List
        name="tickets"
        rows={data.supportTickets}
        sorts={{
          Subject: (t) => t.subject,
          Status: (t) => t.status,
          Replies: (t) =>
            data.ticketReplies.filter((r) => r.ticketId === t._id).length,
        }}
        terms={(t) => t.subject + " " + t.body}
        headers={["Subject", "Status", "Order", "Replies"]}
        render={(t) => (
          <TableRow key={t._id}>
            <TableCell>
              <Link onClick={() => open({ view: "ticket", id: t._id })}>
                {t.subject}
              </Link>
            </TableCell>
            <TableCell>
              <Badge text={t.status} />
            </TableCell>
            <TableCell>
              {data.orders.find((o) => o._id === t.orderId) ? (
                <a href={orderHref(t.orderId!)}>
                  {data.orders.find((o) => o._id === t.orderId)?.number}
                </a>
              ) : (
                "—"
              )}
            </TableCell>
            <TableCell>
              {data.ticketReplies.filter((r) => r.ticketId === t._id).length}
            </TableCell>
          </TableRow>
        )}
      />
    );
  return (
    <List
      name="customers"
      rows={data.customers}
      sorts={{
        Customer: (c) => c.displayName,
        Email: (c) => c.email,
        Orders: (c) => data.orders.filter((o) => o.customerId === c._id).length,
        "Wallet balance": (c) =>
          data.wallets.find((w) => w.customerId === c._id)?.balanceMinor ?? 0n,
        Held: (c) =>
          data.wallets.find((w) => w.customerId === c._id)?.heldMinor ?? 0n,
      }}
      terms={(c) => c.displayName + " " + c.email}
      headers={["Customer", "Email", "Orders", "Wallet balance", "Held"]}
      render={(c) => {
        const wallet = data.wallets.find((w) => w.customerId === c._id);
        return (
          <TableRow key={c._id}>
            <TableCell>
              <Link onClick={() => open({ view: "customer", id: c._id })}>
                {c.displayName}
              </Link>
            </TableCell>
            <TableCell>{c.email}</TableCell>
            <TableCell>
              {data.orders.filter((o) => o.customerId === c._id).length}
            </TableCell>
            <TableCell>{money(wallet?.balanceMinor ?? 0n)}</TableCell>
            <TableCell>{money(wallet?.heldMinor ?? 0n)}</TableCell>
          </TableRow>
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
  drafts,
}: Context & {
  panel: Panel;
  drafts: Map<string, { body: string; visible: boolean }>;
}) {
  const { t } = useI18n();
  const [replyVersion, setReplyVersion] = useState(0);
  if (panel.view === "ticket") {
    const ticket = data.supportTickets.find(
      (ticket) => ticket._id === panel.id,
    )!;
    const draft = drafts.get(ticket._id) ?? { body: "", visible: false };
    const order = data.orders.find((o) => o._id === ticket.orderId);
    return (
      <>
        <h3>{ticket.subject}</h3>
        <p>{ticket.body}</p>
        {order && (
          <a className="link" href={orderHref(order._id)}>
            {order.number}
          </a>
        )}
        {data.ticketReplies
          .filter((r) => r.ticketId === ticket._id)
          .map((r) => (
            <p key={r._id}>
              <b>{t(r.visibleToCustomer ? "Reply" : "Internal note")}</b> ·{" "}
              {r.body}
            </p>
          ))}
        {ticket.status === "open" && (
          <Action
            key={replyVersion}
            label="Save reply"
            submit={async (v) => {
              await run(api.admin.reply, {
                ticketId: ticket._id,
                body: v("body"),
                visibleToCustomer: !!v("visible"),
              });
              drafts.delete(ticket._id);
              // Reset restored drafts too. Radix resets to the initially checked value.
              setReplyVersion((version) => version + 1);
            }}
          >
            <Field>
              <FieldLabel htmlFor="reply-body">{t("Reply")}</FieldLabel>
              <Textarea
                id="reply-body"
                aria-label={t("Reply")}
                name="body"
                required
                defaultValue={draft.body}
                onChange={(e) => {
                  draft.body = e.target.value;
                  drafts.set(ticket._id, draft);
                }}
              />
            </Field>
            <Field orientation="horizontal">
              <Checkbox
                id="reply-visible"
                name="visible"
                defaultChecked={draft.visible}
                onCheckedChange={(checked) => {
                  draft.visible = checked === true;
                  drafts.set(ticket._id, draft);
                }}
              />
              <FieldLabel htmlFor="reply-visible">
                {t("Visible to customer")}
              </FieldLabel>
            </Field>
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
              {t("Available balance")}{" "}
              <b>{money(wallet.balanceMinor - wallet.heldMinor)}</b>
            </p>
            <p>
              {t("Held")} <b>{money(wallet.heldMinor)}</b>
            </p>
          </div>
          <Disclosure label={t("Freeze funds")}>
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
              <Field>
                <FieldLabel htmlFor="freeze-amount">{t("Amount")}</FieldLabel>
                <Input
                  id="freeze-amount"
                  required
                  name="amount"
                  type="number"
                  min=".01"
                  step=".01"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="freeze-reason">{t("Reason")}</FieldLabel>
                <Input id="freeze-reason" required name="reason" />
              </Field>
            </Action>
          </Disclosure>
          {data.walletHolds
            .filter(
              (h) =>
                h.walletId === wallet._id &&
                h.status === "active" &&
                h.kind === "manual",
            )
            .map((h) => (
              <Disclosure
                key={h._id}
                label={t("Release {amount}", { amount: money(h.amountMinor) })}
              >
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
                  <Field>
                    <FieldLabel htmlFor={`release-reason-${h._id}`}>
                      {t("Reason")}
                    </FieldLabel>
                    <Input
                      id={`release-reason-${h._id}`}
                      required
                      name="reason"
                    />
                  </Field>
                </Action>
              </Disclosure>
            ))}
          <h3>{t("Wallet activity")}</h3>
          {data.walletEntries
            .filter((e) => e.walletId === wallet._id)
            .sort((a, b) => Number(b.sequence - a.sequence))
            .map((e) => (
              <p key={e._id}>
                #{e.sequence} · {t(e.kind)} · {money(e.deltaMinor)} ·{" "}
                {t("Balance")} {money(e.afterMinor)}
              </p>
            ))}
        </>
      )}
      <h3>{t("Orders")}</h3>
      {data.orders
        .filter((o) => o.customerId === customer._id)
        .map((o) => (
          <a className="customer-order" key={o._id} href={orderHref(o._id)}>
            <b>{o.number}</b> <span>{money(o.totalMinor)}</span>
          </a>
        ))}
    </>
  );
}
