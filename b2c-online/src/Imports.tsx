import { usePendingAction } from "./feedback";
import { useEffect, useRef, useState } from "react";
import { defineSheet, field } from "@arcubase-packages/sheet-reader";
import { SheetReader } from "@arcubase-packages/sheet-reader-react";
import "@arcubase-packages/sheet-reader-react/styles.css";
import { Upload, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FieldError } from "@/components/ui/field";
import { api } from "../arcubase/_generated/api";
import type { ImportTask } from "../arcubase/imports";
import { useI18n } from "./i18n";
import { importsZh } from "./locales/imports";
import { Badge, Disclosure, type Context } from "./ui";

const formats = {
  products: {
    title: "Product drafts",
    help: "Create one draft per SKU. Existing products stay unchanged. Set a selling price before publishing.",
    columns: {
      sku: "SKU",
      title: "Product name",
      description: "Product description",
    },
  },
  orders: {
    title: "Customer orders",
    help: "Use one row per SKU. Repeat the external order number and delivery details for each line. Checkout uses store prices and reserves stock. Verify the payment before shipping.",
    columns: {
      externalId: "External order number",
      sku: "SKU",
      quantity: "Import quantity",
      email: "Customer email",
      recipient: "Recipient name",
      phone: "Recipient phone",
      countryCode: "Destination country code",
      city: "Delivery city",
      line1: "Delivery address",
    },
  },
  stock: {
    title: "Stock counts",
    help: "Enter the counted total for each SKU and location. Review changes before confirming.",
    columns: {
      sku: "SKU",
      location: "Location code",
      onHand: "Counted quantity",
    },
  },
};

function UploadSheet({
  run,
  kind,
}: Pick<Context, "run"> & { kind: ImportTask["kind"] }) {
  const { locale, t, errorText } = useI18n();
  const upload = usePendingAction();
  const { title, columns, help } = formats[kind];
  const fields = Object.fromEntries(
    Object.entries(columns).map(([key, label]) => [
      key,
      field
        .string(t(label))
        .aliases([locale === "en-US" ? (importsZh[label] ?? label) : label]),
    ]),
  );
  const sheet = defineSheet({ fields });
  const headers = Object.values(fields)
    .map((f) => f.label)
    .join(",");
  return (
    <Card className="gap-3 p-4">
      <h3 className="font-semibold">{t(title)}</h3>
      <p className="text-muted-foreground grow text-sm">{t(help)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <SheetReader
          schema={{
            ...sheet,
            async open(file, options) {
              if (file.size > 10 * 1024 * 1024)
                throw Error(t("File exceeds 10 MB"));
              return sheet.open(file, options);
            },
          }}
          locale={locale === "en-US" ? "en" : "zh-CN"}
          title={t(title)}
          instructions={t(help)}
          onConfirm={async (source) => {
            if (!upload.begin()) return;
            try {
              const rows: Record<string, string>[] = [];
              for await (const chunk of source.batches(101)) {
                if (rows.length + chunk.length > 100)
                  throw Error(t("Import 1 to 100 rows"));
                for (const { data, rowNumber } of chunk) {
                  const row: Record<string, string> = {};
                  for (const [key, column] of Object.entries(fields)) {
                    const value = data[key]?.trim() ?? "";
                    if (!value && key !== "description")
                      throw Error(
                        t("Row {row} is missing {field}", {
                          row: rowNumber,
                          field: column.label,
                        }),
                      );
                    row[key] = value;
                  }
                  rows.push(row);
                }
              }
              try {
                await run(api.imports.prepare, { kind, rows });
              } catch (error) {
                throw Error(
                  errorText(
                    error instanceof Error ? error.message : "Import failed",
                  ),
                );
              }
            } finally {
              upload.finish();
            }
          }}
        >
          <Button
            variant="outline"
            disabled={upload.busy}
            aria-busy={upload.busy}
          >
            <Upload />
            {t("Select file")}
          </Button>
        </SheetReader>
        <Button variant="link" asChild>
          <a
            download={kind + ".csv"}
            href={
              "data:text/csv;charset=utf-8," +
              encodeURIComponent("\uFEFF" + headers + "\r\n")
            }
          >
            <Download />
            {t("Download CSV template")}
          </a>
        </Button>
      </div>
    </Card>
  );
}

function Batch({ task, run }: Pick<Context, "run"> & { task: ImportTask }) {
  const { t, locale, errorText } = useI18n();
  const { busy, pending, begin, finish } = usePendingAction();
  const cancel = usePendingAction();
  const [error, setError] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { status, taskId } = task;
  const active = ["prepared", "queued", "running"].includes(status);
  async function execute(action: "cancel" | "retry" | "start") {
    setError("");
    if (
      action === "cancel"
        ? !cancel.begin()
        : cancel.isLocked() || !begin(action)
    )
      return;
    try {
      if (action === "cancel") await run(api.imports.cancel, { taskId });
      else if (action === "retry") await run(api.imports.retry, { taskId });
      else {
        if (status === "prepared") await run(api.imports.confirm, { taskId });
        while (mounted.current && (await run(api.imports.step, { taskId }))) {
          /* Each call commits one item. */
        }
      }
    } catch (e) {
      setError(errorText(e instanceof Error ? e.message : "Import failed"));
    } finally {
      if (action === "cancel") cancel.finish();
      else finish();
    }
  }
  return (
    <Card className="gap-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <strong>{t(formats[task.kind].title)}</strong>
        <Badge text={status} />
        <small className="grow">
          {new Date(task.createdAt).toLocaleString(locale)}
        </small>
        {active ? (
          <>
            <Button
              variant="outline"
              aria-busy={cancel.busy}
              disabled={cancel.busy}
              onClick={() => execute("cancel")}
            >
              {t("Cancel import")}
            </Button>
            <Button
              aria-busy={pending === "start"}
              disabled={busy || cancel.busy}
              onClick={() => execute("start")}
            >
              {t(
                busy
                  ? "Importing…"
                  : status === "prepared"
                    ? "Confirm import"
                    : "Resume import",
              )}
            </Button>
          </>
        ) : (
          !task.retried &&
          status !== "completed" && (
            <Button
              variant="outline"
              aria-busy={pending === "retry"}
              disabled={busy || cancel.busy}
              onClick={() => execute("retry")}
            >
              {t("Prepare retry")}
            </Button>
          )
        )}
      </div>
      {error && <FieldError>{error}</FieldError>}
      <Disclosure
        defaultOpen={status === "prepared" || !!task.failedCount}
        label={t("{done} of {total} succeeded · {failed} failed", {
          done: task.succeededCount,
          total: task.totalCount,
          failed: task.failedCount,
        })}
      >
        <ul className="divide-y">
          {task.items.map((item, i) => (
            <li
              className="flex flex-wrap items-center gap-3 py-2 text-sm"
              key={i}
            >
              <Badge text={item.status} />
              <span className="break-all">{item.label}</span>
              {item.error && <FieldError>{errorText(item.error)}</FieldError>}
            </li>
          ))}
        </ul>
      </Disclosure>
    </Card>
  );
}

export function Imports({ data, run }: Context) {
  const { t } = useI18n();
  return (
    <section className="grid gap-4">
      <p className="text-muted-foreground text-sm">
        {t(
          "Use a CSV or XLSX file up to 10 MB with 1–100 data rows. Review the prepared batch before confirming.",
        )}
      </p>
      <div className="grid gap-4 xl:grid-cols-3">
        {(["products", "orders", "stock"] as const).map((kind) => (
          <UploadSheet key={kind} kind={kind} run={run} />
        ))}
      </div>
      <h2 className="font-semibold">{t("Import batches")}</h2>
      {data.imports?.length ? (
        data.imports.map((task) => (
          <Batch key={task.taskId} task={task} run={run} />
        ))
      ) : (
        <p>{t("No imports yet")}</p>
      )}
    </section>
  );
}
