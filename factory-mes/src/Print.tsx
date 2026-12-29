import { LoadingRows } from "./components/loading";
import { AsyncButton } from "./components/async-action";
import { useI18n } from "./i18n";
import { Button } from "./components/ui/button";
import { Label } from "./components/ui/label";
import { SelectField, Choice } from "./components/select-field";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Printer,
  QrCode,
  Save,
} from "lucide-react";
import type { Doc, Props, Snapshot } from "./types";
import { byId, date, has, ops, type Order } from "./ui";
import { add, div, mul } from "../arcubase/lib/decimal";

type Preset = Doc<"printTemplates">;
type Row = { name: string; detail: string; qr: string };
type Sheet = { head: string; code: string; items: Row[]; foot: string };
const fields = {
  no: "工单编号",
  product: "产品名称",
  qty: "计划数",
  spec: "产品规格",
  code: "产品编号",
};

// Keep Chinese copy legible when the browser has no embeddable CJK font.
function image(
  tr: ReturnType<typeof useI18n>["t"],
  width: number,
  height: number,
  strings: string[],
  layout: "default" | "center" | "demoHeader" = "default",
) {
  const canvas = document.createElement("canvas");
  canvas.width = width * 9;
  canvas.height = height * 9;
  const c = canvas.getContext("2d");
  if (!c) throw new Error(tr("当前浏览器不支持生成打印图片"));
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  const center = layout === "center";
  c.textAlign = center ? "center" : "left";
  c.textBaseline = "middle";
  // Reserve the example manufacturer's mark for its own traveler header.
  if (layout === "demoHeader") {
    c.save();
    c.translate(16, canvas.height / 2 - 90);
    c.scale(1.8, 1.8);
    c.fillStyle = "#135cc2";
    c.fill(new Path2D("M50 0 94 25 70 39 50 28 6 53 6 25Z"));
    c.fillStyle = "#102c50";
    c.fill(new Path2D("M94 30 94 75 50 100 50 73 71 61 71 43Z"));
    c.fillStyle = "#169caa";
    c.fill(new Path2D("M6 58 29 45 29 61 46 71 46 98 6 75Z"));
    c.restore();
  }
  const inset = layout === "demoHeader" ? 224 : 16;
  const gap = Math.min(canvas.height / (strings.length + 0.45), 62);
  for (const [idx, str] of strings.entries()) {
    c.font =
      (idx ? "400 " : "700 ") +
      Math.round(gap * (idx ? 0.61 : 0.77)) +
      "px system-ui, sans-serif";
    c.fillStyle = idx ? "#354554" : "#101d2a";
    c.fillText(
      str,
      center ? canvas.width / 2 : inset,
      canvas.height / 2 + gap * (idx - (strings.length - 1) / 2),
      canvas.width - inset - 16,
    );
  }
  if (!center) {
    c.fillStyle = "#aab6be";
    c.fillRect(0, canvas.height - 2, canvas.width, 2);
  }
  return canvas.toDataURL("image/png");
}
async function documentPdf(
  tr: ReturnType<typeof useI18n>["t"],
  data: Snapshot,
  orders: Order[],
  preset: Preset,
  first: string,
  second: string,
  signal: AbortSignal,
) {
  const { defineTemplate, renderBatch } = await import(
    "@arcubase-packages/print"
  );
  if (preset.kind.startsWith("label")) {
    const compact = preset.kind === "label30x40",
      width = compact ? 30 : 80,
      height = compact ? 40 : 60;
    const template = defineTemplate<{ code: string; description: string }>({
      page: { width, height, mode: "card" },
      columns: [width],
      rows: [
        {
          height: compact ? 27 : 42,
          cells: [{ type: "qrcode", value: (r) => r.code, align: "center" }],
        },
        {
          height: compact ? 12 : 16,
          cells: [
            {
              type: "image",
              value: (r) => r.description,
              objectFit: "contain",
            },
          ],
        },
      ],
    });
    return renderBatch(
      template,
      orders.map((o) => {
        const item = byId(data.items, o.itemId);
        const values: Record<string, string> = {
          no: o.no,
          product: item?.name ?? "",
          code: item?.code ?? "",
          spec: item?.spec ?? "",
          qty: o.planQty + (item?.unit ?? ""),
        };
        return {
          code: o.no,
          description: image(
            tr,
            width,
            compact ? 12 : 16,
            [values[first], values[second]],
            "center",
          ),
        };
      }),
      { signal },
    );
  }
  const a5 = preset.kind === "travelerA5",
    materials = preset.kind === "materialList";
  const width = a5 ? 148 : 210,
    height = a5 ? 210 : 297,
    max = a5 ? 6 : 9;
  const sheets: Sheet[] = [];
  for (const o of orders) {
    const item = byId(data.items, o.itemId);
    const bom: { baseQty: string; lines: Doc<"bomLines">[] } = JSON.parse(
      o.bomSnapshot ?? '{"lines":[]}',
    );
    const entries: Row[] = materials
      ? bom.lines.map((l) => {
          const mat = byId(data.items, l.componentItemId);
          const qty = div(
            mul(mul(o.planQty, l.qtyPer), add("1", l.scrapRate)),
            bom.baseQty,
          );
          return {
            name: [mat?.code, mat?.name, mat?.spec].join("    "),
            detail:
              (l.issueMethod === "pick" ? tr("工单领料") : tr("报工扣料")) +
              "    " +
              qty +
              " " +
              mat?.unit,
            qr: "",
          };
        })
      : ops(data, o._id).map((op) => ({
          name:
            String(op.seq).padStart(2, "0") +
            "    " +
            op.processName +
            "     " +
            (byId(data.lines, op.lineId)?.name ?? tr("待排产")) +
            tr("     计划 ") +
            op.planQty +
            " " +
            item?.unit,
          detail:
            op.qrCode +
            tr("      良品 __________    不良 __________    签名 __________"),
          qr: op.qrCode,
        }));
    const pages = Math.max(1, Math.ceil(entries.length / max));
    for (let i = 0; i < pages; i++) {
      const items = entries.slice(i * max, (i + 1) * max);
      if (!items.length)
        items.push({
          name: materials ? tr("无用料明细") : tr("无工序任务"),
          detail: "",
          qr: "",
        });
      sheets.push({
        head: image(
          tr,
          width - 48,
          34,
          [
            data.settings[0].factoryName +
              "  /  " +
              (materials ? tr("用料清单") : tr("工单流转卡")),
            o.no +
              "    " +
              item?.code +
              "    " +
              item?.name +
              "    " +
              item?.spec,
            tr("计划 ") +
              o.planQty +
              " " +
              item?.unit +
              tr("    交期 ") +
              date(o.planEnd),
          ],
          !materials && data.settings[0].factoryName === "示例精密制造有限公司"
            ? "demoHeader"
            : "default",
        ),
        code: o.no,
        items,
        foot: image(tr, width - 16, 10, [
          tr("制单 __________        复核 __________        ") +
            o.no +
            "      " +
            (i + 1) +
            " / " +
            pages,
        ]),
      });
    }
  }
  const rows = sheets.reduce((n, s) => Math.max(n, s.items.length), 0);
  const textWidth = width - 16 - (materials ? 0 : 24);
  const template = defineTemplate<Sheet>({
    page: { width, height, mode: "card" },
    columns: [8, width - 48, 8, 24, 8],
    rows: [
      { height: 7, cells: [] },
      {
        height: 34,
        cells: [
          { value: "" },
          { type: "image", value: (r) => r.head },
          { value: "" },
          { type: "qrcode", value: (r) => r.code },
          { value: "" },
        ],
      },
      ...Array.from({ length: rows }, (_, i) => ({
        height: 24,
        cells: [
          { value: "" },
          {
            type: "image" as const,
            colSpan: materials ? 3 : 2,
            value: (s: Sheet) =>
              s.items[i]
                ? image(tr, textWidth, 24, [s.items[i].name, s.items[i].detail])
                : "",
          },
          ...(materials
            ? []
            : [
                {
                  type: "qrcode" as const,
                  value: (s: Sheet) => s.items[i]?.qr ?? "",
                },
              ]),
          { value: "" },
        ],
      })),
      {
        height: 10,
        cells: [
          { value: "" },
          { colSpan: 3, type: "image", value: (r) => r.foot },
          { value: "" },
        ],
      },
    ],
  });
  return renderBatch(template, sheets, { signal });
}

function file(bytes: Uint8Array, type: string) {
  return URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type }));
}

export default function Print({
  orderId,
  data: d,
  go,
  run,
}: Props & { orderId: string }) {
  const { t: tr, locale } = useI18n();

  const templateName = (preset: Preset) =>
    [
      "工单流转卡 A4",
      "工单流转卡 A5",
      "二维码 30×40 mm",
      "二维码 80×60 mm",
      "用料清单",
    ].includes(preset.name)
      ? tr(preset.name)
      : preset.name;
  const [template, select] = useState(
    d.printTemplates.find((t) => t.isDefault) ?? d.printTemplates[0],
  );
  const [order, setOrder] = useState(orderId || d.workOrders[0]?._id);
  const [first, setFirst] = useState(template?.line1Field ?? "no"),
    [second, setSecond] = useState(template?.line2Field ?? "product");
  const [pdf, setPdf] = useState<{
    url: string;
    count: number;
    bytes: Uint8Array;
  }>();
  const [png, setPng] = useState<string>();
  const [page, setPage] = useState(1),
    [error, setError] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  const [attempt, retry] = useState(0);
  const [ready, setReady] = useState(false);
  const batch = order?.split(",") ?? [];
  const orders = d.workOrders.filter((o) => batch.includes(o._id));
  const label = template?.kind.startsWith("label");
  useEffect(() => {
    if (!orders.length || !template) return;
    const controller = new AbortController();
    let url = "";
    setError("");
    setPdf(undefined);
    setPage(1);
    setReady(false);
    documentPdf(tr, d, orders, template, first, second, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.diagnostics.length)
          throw Error(result.diagnostics[0].message);
        url = file(result.pdf, "application/pdf");
        setPdf({ url, bytes: result.pdf, count: result.pageCount });
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(String(err));
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [order, template, first, second, d, locale, attempt]);
  useEffect(() => {
    setPng(undefined);
    if (!pdf) return;
    setError("");
    let cancelled = false,
      url = "";
    Promise.all([
      import("@arcubase-packages/print/preview"),
      import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
    ])
      .then(([{ preview }, worker]) =>
        preview(pdf.bytes, {
          page,
          dpi: label ? 280 : 120,
          workerSrc: worker.default,
        }),
      )
      .then((bytes) => {
        if (!cancelled) {
          url = file(bytes, "image/png");
          setPng(url);
        }
      })
      .catch((err) => {
        if (!cancelled)
          setError(tr("无法生成预览，请下载 PDF 查看。") + String(err));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdf, page, label, locale]);
  if (!template || !orders.length || orders.length !== batch.length)
    return <div className="panel">{tr("请选择可访问的工单和打印模板。")}</div>;
  return (
    <section className="stack">
      <div className="panel toolbar apart">
        <div className="toolbar">
          <Button
            variant="outline"
            className="icon-btn"
            aria-label={tr("返回工单")}
            onClick={() => go("/production/work-orders")}
          >
            <ArrowLeft />
          </Button>
          <h2>{tr("打印模板")}</h2>
          <span className="muted">
            {tr("已选 {count} 张工单", { count: orders.length })}
          </span>
        </div>
        <div className="toolbar">
          <Button
            variant="outline"
            disabled={!pdf}
            onClick={() => {
              if (!pdf) return;
              const link = document.createElement("a");
              link.href = pdf.url;
              link.download =
                templateName(template) + "-" + orders[0].no + ".pdf";
              link.click();
            }}
          >
            <Download />
            {tr("下载 PDF")}
          </Button>
          <Button
            variant="default"
            className="primary"
            disabled={!pdf || !ready}
            onClick={() => frame.current?.contentWindow?.print()}
          >
            <Printer />
            {tr("直接打印")}
          </Button>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          alignItems: "flex-start",
        }}
      >
        <aside
          className="panel stack"
          style={{ flex: "1 1 258px", minWidth: 0 }}
        >
          <h3>{tr("选择模板")}</h3>
          {d.printTemplates.map((t) => (
            <Button
              variant="outline"
              key={t._id}
              aria-pressed={t._id === template._id}
              style={{
                justifyContent: "flex-start",
                height: 44,
                ...(t._id === template._id
                  ? {
                      background: "#e5f1ff",
                      color: "#1769c5",
                      borderColor: "#8bc1ff",
                    }
                  : {}),
              }}
              onClick={() => {
                select(t);
                setFirst(t.line1Field ?? "no");
                setSecond(t.line2Field ?? "product");
              }}
            >
              {t.kind.startsWith("label") ? <QrCode /> : <FileText />}
              {templateName(t)}
            </Button>
          ))}
          {!orderId && (
            <Label>
              {tr("预览工单")}
              <SelectField
                value={order}
                onValueChange={(next) => setOrder(next)}
              >
                {d.workOrders.map((o) => (
                  <Choice key={o._id} value={o._id}>
                    {o.no}
                  </Choice>
                ))}
              </SelectField>
            </Label>
          )}
          {label ? (
            <>
              <Label>
                {tr("第一行取值")}
                <SelectField
                  value={first}
                  onValueChange={(next) => setFirst(next)}
                >
                  {Object.entries(fields).map(([k, v]) => (
                    <Choice key={k} value={k}>
                      {tr(v)}
                    </Choice>
                  ))}
                </SelectField>
              </Label>
              <Label>
                {tr("第二行取值")}
                <SelectField
                  value={second}
                  onValueChange={(next) => setSecond(next)}
                >
                  {Object.entries(fields).map(([k, v]) => (
                    <Choice key={k} value={k}>
                      {tr(v)}
                    </Choice>
                  ))}
                </SelectField>
              </Label>
              {has(d, "admin") && (
                <AsyncButton
                  variant="outline"
                  onClick={() =>
                    run("template", {
                      id: template._id,
                      line1Field: first,
                      line2Field: second,
                    }).catch(() => {})
                  }
                >
                  <Save />
                  {tr("保存模板")}
                </AsyncButton>
              )}
              <p className="muted">
                {tr("扫描工单二维码，选择工序进行报工。")}
              </p>
            </>
          ) : (
            <p className="muted">
              {template.kind === "materialList"
                ? tr("按工单创建时的用料清单计算物料需求量。")
                : tr("扫描顶部工单码查看任务，扫描行尾工序码直接进入该工序。")}
            </p>
          )}
        </aside>
        <div className="panel stack" style={{ flex: "3 1 560px", minWidth: 0 }}>
          <div className="toolbar apart">
            <h3>{tr("模板效果预览")}</h3>
            {pdf && (
              <div className="toolbar">
                <Button
                  variant="outline"
                  disabled={page <= 1 || (!png && !error)}
                  aria-label={tr("上一页")}
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft />
                </Button>
                {page} / {pdf.count}
                <Button
                  variant="outline"
                  disabled={page >= pdf.count || (!png && !error)}
                  aria-label={tr("下一页")}
                  onClick={() => setPage(page + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
            )}
          </div>
          <div
            style={{
              background: "#eef2f6",
              padding: 24,
              display: "grid",
              placeItems: "center",
              minHeight: 420,
              borderRadius: 8,
            }}
          >
            {error ? (
              <div className="stack">
                <p role="alert">{error}</p>
                <Button variant="outline" onClick={() => retry((n) => n + 1)}>
                  {tr("重试")}
                </Button>
              </div>
            ) : png ? (
              <img
                src={png}
                alt={templateName(template) + tr("预览")}
                style={{
                  width: "100%",
                  maxWidth: label ? 310 : 520,
                  boxShadow: "0 3px 16px #102b4217",
                }}
              />
            ) : (
              <LoadingRows label={tr("正在生成预览…")} rows={4} />
            )}
          </div>
          {pdf && (
            <iframe
              ref={frame}
              title={tr("打印文件")}
              src={pdf.url}
              onLoad={() => setReady(true)}
              style={{
                position: "absolute",
                width: 1,
                height: 1,
                opacity: 0,
                pointerEvents: "none",
              }}
            />
          )}
        </div>
      </div>
    </section>
  );
}
