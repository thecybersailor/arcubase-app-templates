import { Card } from "@/components/ui/card";
import { api } from "../arcubase/_generated/api";
import { useI18n } from "./i18n";
import { Action, type Context } from "./ui";

export function TrackingQueue({ data, run }: Context) {
  const { locale, t } = useI18n();
  const queue = data.trackingQueue;
  if (!queue) return null;
  const { available, queued, manual } = queue;
  return (
    <Card className="gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{t("Shipment tracking")}</h2>
        {available > 0 && (
          <Action
            label="Check all eligible shipments"
            submit={() => run(api.tracking.enqueueBatch, {})}
          >
            <span>
              {t("Ready for tracking ({count})", { count: available })}
            </span>
          </Action>
        )}
      </div>
      {!available && !queued.length && (
        <p className="text-muted-foreground">
          {t(
            manual
              ? "This store uses manual tracking. Add tracking events in the order details."
              : "No shipments are eligible for automatic tracking.",
          )}
        </p>
      )}
      {queued.map(
        ({ fulfillmentId, trackingNumber, status, attempt, dueAt }) => (
          <div
            key={fulfillmentId}
            className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
          >
            <span className="break-all">{trackingNumber}</span>
            {status === "archived" ? (
              <Action
                label="Retry tracking"
                submit={() => run(api.tracking.retry, { fulfillmentId })}
              >
                <span>
                  {t("Tracking failed after {count} attempts", {
                    count: attempt,
                  })}
                </span>
              </Action>
            ) : (
              <span className="text-muted-foreground">
                {status === "leased"
                  ? t("Checking shipment")
                  : attempt
                    ? t("Next tracking attempt at {time}", {
                        time: new Date(dueAt).toLocaleString(locale),
                      })
                    : t("Queued for tracking")}
              </span>
            )}
          </div>
        ),
      )}
    </Card>
  );
}
