import { LoadingRows } from "./feedback";
import { useEffect, useState, useRef } from "react";
import { Printer, Download, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useI18n } from "./i18n";
import {
  printLabels,
  type DocumentRequest,
  type PrintData,
} from "./lib/printing";
import type { Doc } from "./ui";

type Props = { data: PrintData } & (
  | DocumentRequest
  | { variants: Doc<"productVariants">[] }
);
type FileState = { url: string; bytes: Uint8Array; count: number };

function fileUrl(bytes: Uint8Array, type: string) {
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
}
export function PrintButton(props: Props) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  if ("orders" in props && props.orders && props.data.role !== "manager")
    return null;
  const title = t(
    "variants" in props
      ? "Print barcodes"
      : props.orders
        ? props.orders.length > 1
          ? "Print orders"
          : "Print order"
        : props.job
          ? "Print pick list"
          : "Print packing slip",
  );
  const disabled =
    "variants" in props ? !props.variants.length : props.orders?.length === 0;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled}>
          <Printer />
          {title}
        </Button>
      </DialogTrigger>
      {open && (
        <DialogContent
          aria-describedby={undefined}
          className="sm:max-w-2xl max-h-[92dvh] overflow-auto"
        >
          <DialogTitle>{title}</DialogTitle>
          <Preview key={locale} request={props} title={title} />
        </DialogContent>
      )}
    </Dialog>
  );
}
function Preview({ request, title }: { request: Props; title: string }) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const [pdf, setPdf] = useState<FileState>();
  const [ready, setReady] = useState(false);
  const [page, setPage] = useState(1);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let url = "";
    setReady(false);
    setPdf(undefined);
    setPage(1);
    setError("");
    setWarning("");
    async function prepare() {
      const { data } = request;
      if ("variants" in request) {
        const { labels, missing } = printLabels(data, request.variants);
        if (!labels.length) throw Error("No barcodes available");
        if (missing.length)
          setWarning(
            t("Skipped SKUs without barcodes: {skus}", {
              skus: missing.join(", "),
            }),
          );
        return (await import("./lib/printPdf")).labelPdf(labels, signal);
      }
      return (await import("./lib/printPdf")).orderPdf(
        data,
        request,
        t,
        signal,
      );
    }
    prepare()
      .then((result) => {
        if (signal.aborted) return;
        if (result.diagnostics.length)
          throw Error(result.diagnostics[0].message);
        url = fileUrl(result.pdf, "application/pdf");
        setPdf({ url, bytes: result.pdf, count: result.pageCount });
      })
      .catch((e) => {
        if (!signal.aborted)
          setError(
            t("Could not prepare PDF: {reason}", {
              reason: t(e instanceof Error ? e.message : String(e)),
            }),
          );
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [request, t]);
  useEffect(() => {
    setPreview("");
    if (!pdf) return;
    let cancelled = false,
      url = "";
    Promise.all([
      import("@arcubase-packages/print/preview"),
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    ])
      .then(([{ preview }, worker]) =>
        preview(pdf.bytes, {
          page,
          dpi: "variants" in request ? 280 : 120,
          workerSrc: worker.default,
        }),
      )
      .then((bytes) => {
        if (!cancelled) {
          url = fileUrl(bytes, "image/png");
          setPreview(url);
        }
      })
      .catch(() => {
        if (!cancelled)
          setError(t("Preview unavailable. Download the PDF to view it."));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdf, page, request, t]);
  return (
    <>
      {warning && <p role="status">{warning}</p>}
      <div className="flex flex-wrap gap-2 items-center">
        <Button
          type="button"
          variant="outline"
          disabled={!pdf}
          onClick={() => {
            if (!pdf) return;
            const link = document.createElement("a");
            link.href = pdf.url;
            link.download = title + ".pdf";
            link.click();
          }}
        >
          <Download />
          {t("Download PDF")}
        </Button>
        <Button
          type="button"
          disabled={!pdf || !ready}
          onClick={() => {
            try {
              frame.current!.contentWindow!.print();
            } catch {
              setError(
                t("Printing unavailable. Download the PDF to print it."),
              );
            }
          }}
        >
          <Printer />
          {t("Print")}
        </Button>
        {pdf && pdf.count > 1 && (
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("Previous page")}
              disabled={page <= 1 || (!preview && !error)}
              onClick={() => {
                setError("");
                setPage(page - 1);
              }}
            >
              <ChevronLeft />
            </Button>
            {page} / {pdf.count}
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={t("Next page")}
              disabled={page >= pdf.count || (!preview && !error)}
              onClick={() => {
                setError("");
                setPage(page + 1);
              }}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="grid place-items-center bg-muted p-3 rounded-md">
        {preview ? (
          <img
            className="max-h-[62dvh] max-w-full shadow-sm"
            src={preview}
            alt={t("PDF preview")}
          />
        ) : (
          !error && <LoadingRows label={t("Preparing PDF…")} />
        )}
      </div>
      {pdf && (
        <iframe
          className="absolute size-px opacity-0 pointer-events-none"
          tabIndex={-1}
          ref={frame}
          title={t("Print")}
          src={pdf.url}
          onLoad={() => setReady(true)}
        />
      )}
    </>
  );
}
