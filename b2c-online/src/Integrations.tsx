import { useState } from "react";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { api } from "../arcubase/_generated/api";
import { useI18n } from "./i18n";
import { Action, Badge, type Context } from "./ui";

const topics = [
  "order.created",
  "shipment.created",
  "refund.succeeded",
] as const;

export function Integrations({ data, run, action }: Context) {
  const { t } = useI18n();
  const [secret, reveal] = useState("");
  const settings = data.integrations;
  if (!settings) return null;
  const methods = api.integrations;
  return (
    <>
      <Dialog
        open={!!secret}
        onOpenChange={(open) => {
          if (!open) reveal("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Save this secret now")}</DialogTitle>
            <DialogDescription>
              {t(
                "It will only be shown once. Store it in your secret manager.",
              )}
            </DialogDescription>
          </DialogHeader>
          <code className="select-all break-all rounded-md bg-muted p-3">
            {secret}
          </code>
        </DialogContent>
      </Dialog>
      <Card className="pad border-0">
        <h2>{t("Order API keys")}</h2>
        <small>
          {t(
            "Send the key in the X-Store-Key header with GET /integrations/orders to read the latest 50 order summaries. Customer details are excluded.",
          )}
        </small>
        <Action
          label="Create API key"
          submit={async (v) =>
            reveal(await run(methods.createKey, { name: v("name") }))
          }
        >
          <Field>
            <FieldLabel htmlFor="key-name">{t("Key name")}</FieldLabel>
            <Input id="key-name" name="name" required />
          </Field>
        </Action>
        {settings.keys.map(({ keyId, name, status, lastUsedAt }) => (
          <section key={keyId} className="grid gap-2 border-t pt-4">
            <strong className="break-all">
              {name}{" "}
              <Badge
                text={status}
                label={t(status === "active" ? "Enabled" : status)}
              />
            </strong>
            <small className="break-all">{keyId}</small>
            {lastUsedAt && (
              <small>
                {t("Last used")} · {new Date(lastUsedAt).toLocaleString()}
              </small>
            )}
            {status === "active" && (
              <div className="flex flex-wrap gap-2">
                <Action
                  label="Rotate key"
                  submit={async () => {
                    if (
                      window.confirm(
                        t(
                          "Replace the key and invalidate the current one immediately?",
                        ),
                      )
                    )
                      reveal(await run(methods.rotateKey, { keyId }));
                  }}
                >
                  {null}
                </Action>
                <Action
                  danger
                  label="Revoke key"
                  submit={async () => {
                    if (window.confirm(t("Permanently revoke this API key?")))
                      await run(methods.revokeKey, { keyId });
                  }}
                >
                  {null}
                </Action>
              </div>
            )}
          </section>
        ))}
      </Card>
      <Card className="pad border-0">
        <h2>{t("Outgoing webhooks")}</h2>
        <small>
          {t(
            "Only exact HTTPS URLs in WEBHOOK_CALLBACK_URLS are allowed. No events are sent until you enable a subscription.",
          )}
        </small>
        <Action
          label="Create disabled subscription"
          submit={async (v) => {
            const topic = topics.find((value) => value === v("topic"));
            if (topic)
              reveal(await action(methods.subscribe, { url: v("url"), topic }));
          }}
        >
          <Field>
            <FieldLabel htmlFor="webhook-url">{t("Callback URL")}</FieldLabel>
            <Input type="url" id="webhook-url" name="url" required />
          </Field>
          <Field>
            <FieldLabel htmlFor="webhook-topic">{t("Event type")}</FieldLabel>
            <NativeSelect id="webhook-topic" name="topic">
              {topics.map((topic) => (
                <NativeSelectOption key={topic} value={topic}>
                  {t(topic)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </Action>
        {settings.endpoints.map(
          ({ _id: endpointId, url, status, eventTypes }) => (
            <section key={endpointId} className="grid gap-2 border-t pt-4">
              <strong>
                {eventTypes.map((type) => t(type)).join(", ")}{" "}
                <Badge
                  text={status}
                  label={t(status === "active" ? "Enabled" : "Disabled")}
                />
              </strong>
              <small className="break-all">{url}</small>
              <div className="flex flex-wrap gap-2">
                <Action
                  label={
                    status === "active"
                      ? "Disable subscription"
                      : "Enable automatic delivery"
                  }
                  submit={() =>
                    action(methods.setEnabled, {
                      endpointId,
                      enabled: status !== "active",
                    })
                  }
                >
                  {null}
                </Action>
                <Action
                  label="Rotate signing secret"
                  submit={async () => {
                    if (
                      window.confirm(
                        t("Replace the signing secret immediately?"),
                      )
                    )
                      reveal(await run(methods.rotateEndpoint, { endpointId }));
                  }}
                >
                  {null}
                </Action>
              </div>
            </section>
          ),
        )}
      </Card>
      <Card className="pad border-0">
        <h2>{t("Webhook deliveries")}</h2>
        {!settings.deliveries.length && (
          <small>{t("No webhook deliveries yet.")}</small>
        )}
        {settings.deliveries.map(
          ({
            _id: outboxId,
            eventId,
            endpointId,
            status,
            attempts,
            nextAttemptAt,
            lastErrorClass,
          }) => (
            <section key={outboxId} className="grid gap-2 border-t pt-4">
              <strong className="break-all">
                {eventId} <Badge text={status} />
              </strong>
              <small className="break-all">
                {
                  settings.endpoints.find(
                    (endpoint) => endpoint._id === endpointId,
                  )?.url
                }
              </small>
              <small>
                {t("Attempts")} · {attempts}{" "}
                {lastErrorClass && t(lastErrorClass)}
              </small>
              {status === "pending" && (
                <small>
                  {t("Next attempt")} ·{" "}
                  {new Date(nextAttemptAt).toLocaleString()}
                </small>
              )}
              {status === "dead" && (
                <Action
                  label="Retry delivery"
                  submit={(_, requestId) =>
                    run(methods.retry, { outboxId, requestId })
                  }
                >
                  {null}
                </Action>
              )}
            </section>
          ),
        )}
      </Card>
      <Card className="pad border-0">
        <h2>{t("Tracking webhook")}</h2>
        <small>
          {t(
            "Set TRACKING_WEBHOOK_SECRET in the deployment to accept signed shipment updates at POST /webhooks/tracking.",
          )}
        </small>
      </Card>
    </>
  );
}
