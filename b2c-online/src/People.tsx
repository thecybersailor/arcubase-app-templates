import { MailButton } from "./Mail";
import { matchesTags, TagEditor, TagFilter } from "./Tags";
import { useState, useEffect, useRef } from "react";
import { readAttachment } from "../attachments";
import {
  PublicNote,
  ServiceHistory,
  serviceNotes,
  refundOptions,
  refundLines,
  RefundFields,
  canCancel,
} from "./ServiceActions";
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
  decimal,
  type Doc,
  type Snapshot,
} from "./ui";

export function People({
  data,
  open,
  page,
  money,
  run,
}: Context & { page: string }) {
  const { t, locale } = useI18n();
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
    const currency = (tx: (typeof entries)[number]) =>
      tx.kind === "topUp"
        ? data.shops[0].currency
        : (tx.order?.currency ?? data.shops[0].currency);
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
            <TableCell>
              {money(transaction.amountMinor, currency(transaction))}
            </TableCell>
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
                        currency: currency(transaction),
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
                <>
                  {transaction.externalId ?? "—"}
                  {transaction.status === "pending" &&
                    (transaction.kind === "topUp" ||
                      transaction.source === "external") &&
                    transaction.provider !== "manual" &&
                    transaction.provider !== "internal" &&
                    data.gatewayCodes?.includes(transaction.provider) && (
                      <Action
                        label="Check gateway result"
                        submit={() =>
                          run(api.payments.lookup, {
                            operationKey: transaction.requestKey,
                          })
                        }
                      >
                        {null}
                      </Action>
                    )}
                </>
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
        rows={data.supportTickets.filter((row) => matchesTags(row.tags))}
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
              {!!t.staffUnread && (
                <Badge
                  text="unread"
                  label={locale === "zh-CN" ? "未读" : "Unread"}
                />
              )}
              {t.productId && (
                <small className="block">
                  {data.products.find((p) => p._id === t.productId)?.title}
                </small>
              )}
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
      >
        <TagFilter data={data} system="tickets" />
      </List>
    );
  return (
    <List
      name="customers"
      rows={data.customers.filter((row) => matchesTags(row.tags))}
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
    >
      <TagFilter data={data} system="customers" />
    </List>
  );
}
export function Person({
  action,
  data,
  panel,
  run,
  money,
  drafts,
}: Context & {
  panel: Panel;
  drafts: Map<string, { body: string; visible: boolean }>;
}) {
  const { t, locale } = useI18n();
  const [replyVersion, setReplyVersion] = useState(0);
  const attachment = useRef<HTMLInputElement>(null);
  const current =
    panel.view === "ticket"
      ? data.supportTickets.find((row) => row._id === panel.id)
      : undefined;
  const zh = locale === "zh-CN";
  useEffect(() => {
    if (!current?.staffUnread) return;
    const read = () => {
      if (!document.hidden)
        void run(api.care.markRead, {
          ticketId: current._id,
          merchant: true,
          version: current.staffUnread!,
        }).catch(() => {});
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [current?._id, current?.staffUnread]);
  if (panel.view === "ticket") {
    const ticket = data.supportTickets.find(
      (ticket) => ticket._id === panel.id,
    )!;
    const draft = drafts.get(ticket._id) ?? { body: "", visible: false };
    const order = data.orders.find((o) => o._id === ticket.orderId);
    const wallet = data.wallets.find((w) => w.customerId === ticket.customerId);
    const holds = wallet ? manualHolds(data, wallet) : [];
    const options = order ? refundOptions(data, order) : [];
    return (
      <>
        <h3>{ticket.subject}</h3>
        <p>
          {data.customers.find((c) => c._id === ticket.customerId)?.displayName}
        </p>
        {ticket.productId && (
          <p>{data.products.find((p) => p._id === ticket.productId)?.title}</p>
        )}
        {ticket.returnId && (
          <p>
            {zh ? "退货" : "Return"} · {ticket.returnId}
          </p>
        )}
        {ticket.claimId && (
          <p>
            {zh ? "退款" : "Refund"} · {ticket.claimId}
          </p>
        )}
        <p className="whitespace-pre-wrap">{ticket.body}</p>
        {ticket.photo && (
          <img
            className="max-h-56 rounded-md object-contain"
            alt={ticket.photo.name}
            src={ticket.photo.data}
          />
        )}
        <Badge text={ticket.status} />
        <TagEditor
          data={data}
          run={run}
          system="tickets"
          ids={[ticket._id]}
          tags={ticket.tags}
        />
        <Action
          label={ticket.status === "open" ? "Close ticket" : "Reopen ticket"}
          submit={() =>
            run(api.admin.setTicketStatus, {
              ticketId: ticket._id,
              status: ticket.status === "open" ? "closed" : "open",
            })
          }
        >
          {null}
        </Action>
        {order && (
          <a className="link" href={orderHref(order._id)}>
            {order.number}
          </a>
        )}
        {data.ticketReplies
          .filter((r) => r.ticketId === ticket._id)
          .map((r) => (
            <div key={r._id}>
              <small>{new Date(r._creationTime).toLocaleString(locale)}</small>
              <p className="whitespace-pre-wrap">
                <b>
                  {t(
                    !r.staffId
                      ? "Customer"
                      : r.visibleToCustomer
                        ? "Reply"
                        : "Internal note",
                  )}
                </b>{" "}
                · {r.body}
              </p>
              {r.staffId && r.visibleToCustomer && r.body.trim() && (
                <MailButton
                  ctx={{ action }}
                  target={{ kind: "reply", id: r._id }}
                />
              )}
              {r.photo && (
                <img
                  className="max-h-56 rounded-md object-contain"
                  alt={r.photo.name}
                  src={r.photo.data}
                />
              )}
            </div>
          ))}
        <ServiceHistory
          data={data}
          actions={data.serviceActions.filter((a) =>
            data.ticketReplies.some(
              (r) => r._id === a.replyId && r.ticketId === ticket._id,
            ),
          )}
        />
        {ticket.status === "open" && (
          <Action
            key={ticket._id + ":" + replyVersion}
            label="Save reply"
            submit={async (v, requestKey) => {
              const hold = holds.find((h) => h._id === v("hold"));
              const actions = [
                ...(v("cancel")
                  ? [{ kind: "cancel" as const, ...serviceNotes(v, "cancel") }]
                  : []),
                ...(v("refund")
                  ? [
                      {
                        kind: "refund" as const,
                        ...serviceNotes(v, "refund"),
                        lines: refundLines(options, v),
                      },
                    ]
                  : []),
                ...(v("release") && hold
                  ? [
                      {
                        kind: "release" as const,
                        ...serviceNotes(v, "release"),
                        holdId: hold._id,
                      },
                    ]
                  : []),
                ...(v("freeze")
                  ? [
                      {
                        kind: "freeze" as const,
                        ...serviceNotes(v, "freeze"),
                        amountMinor: minor(v("amount")),
                      },
                    ]
                  : []),
              ];
              const file = attachment.current?.files?.[0];
              await run(api.admin.reply, {
                photo: file ? await readAttachment(file, "image") : undefined,
                requestKey,
                actions,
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
            <Field>
              <FieldLabel htmlFor="reply-photo">
                {zh
                  ? "图片 · JPEG、PNG 或 WebP，最大 390 KB"
                  : "Photo · JPEG, PNG or WebP up to 390 KB"}
              </FieldLabel>
              <Input
                id="reply-photo"
                type="file"
                ref={attachment}
                accept="image/jpeg,image/png,image/webp"
              />
            </Field>
            <ReplyFields
              draft={draft}
              save={() => drafts.set(ticket._id, draft)}
              order={order}
              wallet={wallet}
              options={options}
              holds={holds}
              money={money}
              data={data}
            />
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
      <TagEditor
        data={data}
        run={run}
        system="customers"
        ids={[customer._id]}
        tags={customer.tags}
      />
      <ServiceHistory
        data={data}
        actions={data.serviceActions.filter(
          (a) => a.customerId === customer._id,
        )}
      />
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
                  ...serviceNotes(v, "freeze"),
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
                <Input id="freeze-reason" required name="freeze-reason" />
              </Field>
              <PublicNote prefix="freeze" />
            </Action>
          </Disclosure>
          {manualHolds(data, wallet).map((h) => (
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
                    ...serviceNotes(v, "release-" + h._id),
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
                    name={"release-" + h._id + "-reason"}
                  />
                </Field>
                <PublicNote prefix={"release-" + h._id} />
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
            <b>{o.number}</b> <span>{money(o.totalMinor, o.currency)}</span>
          </a>
        ))}
    </>
  );
}

function manualHolds(data: Snapshot, wallet: Doc<"wallets">) {
  return data.walletHolds.filter(
    (h) =>
      h.walletId === wallet._id && h.status === "active" && h.kind === "manual",
  );
}
function ReplyFields({
  draft,
  save,
  order,
  wallet,
  holds,
  options,
  money,
  data,
}: {
  draft: { body: string; visible: boolean };
  save: () => void;
  order?: Doc<"orders">;
  wallet?: Doc<"wallets">;
  holds: Doc<"walletHolds">[];
  options: ReturnType<typeof refundOptions>;
  money: Context["money"];
  data: Snapshot;
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(draft.visible);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  function action(kind: string, label: string, children: React.ReactNode) {
    return (
      <div className="grid gap-2">
        <Field orientation="horizontal">
          <Checkbox
            id={"reply-" + kind}
            name={kind}
            checked={!!selected[kind]}
            disabled={
              (kind === "cancel" && selected.refund) ||
              (kind === "refund" && selected.cancel)
            }
            onCheckedChange={(checked) =>
              setSelected({ ...selected, [kind]: checked === true })
            }
          />
          <FieldLabel htmlFor={"reply-" + kind}>{t(label)}</FieldLabel>
        </Field>
        {selected[kind] && (
          <>
            {children}
            <Field>
              <FieldLabel htmlFor={kind + "-reason"}>{t("Reason")}</FieldLabel>
              <Input id={kind + "-reason"} name={kind + "-reason"} required />
            </Field>
            {visible && <PublicNote prefix={kind} />}
          </>
        )}
      </div>
    );
  }
  return (
    <>
      <Field orientation="horizontal">
        <Checkbox
          id="reply-visible"
          name="visible"
          defaultChecked={draft.visible}
          onCheckedChange={(checked) => {
            draft.visible = checked === true;
            setVisible(draft.visible);
            save();
          }}
        />
        <FieldLabel htmlFor="reply-visible">
          {t("Visible to customer")}
        </FieldLabel>
      </Field>
      {order &&
        canCancel(data, order) &&
        action(
          "cancel",
          "Cancel order",
          <small>
            {t("Releases reserved inventory and refunds eligible payments.")}
          </small>,
        )}
      {order &&
        options.length > 0 &&
        action(
          "refund",
          "Issue refund",
          <RefundFields
            options={options}
            money={(value) => money(value, order.currency)}
          />,
        )}
      {wallet &&
        wallet.balanceMinor > wallet.heldMinor &&
        action(
          "freeze",
          "Freeze funds",
          <Field>
            <FieldLabel htmlFor="reply-amount">{t("Amount")}</FieldLabel>
            <Input
              id="reply-amount"
              name="amount"
              type="number"
              min=".01"
              step=".01"
              max={decimal(wallet.balanceMinor - wallet.heldMinor)}
              required
            />
          </Field>,
        )}
      {holds.length > 0 &&
        action(
          "release",
          "Release funds",
          <Field>
            <FieldLabel htmlFor="reply-hold">{t("Held funds")}</FieldLabel>
            <NativeSelect name="hold" id="reply-hold" required>
              {holds.map((h) => (
                <NativeSelectOption key={h._id} value={h._id}>
                  {money(h.amountMinor)} · {h._id}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>,
        )}
    </>
  );
}
