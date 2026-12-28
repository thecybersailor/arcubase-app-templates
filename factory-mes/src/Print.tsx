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
  width: number,
  height: number,
  strings: string[],
  center = false,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width * 9;
  canvas.height = height * 9;
  const c = canvas.getContext("2d");
  if (!c) throw new Error("当前浏览器不支持生成打印图片");
  c.fillStyle = "#fff";
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.textAlign = center ? "center" : "left";
  c.textBaseline = "middle";
  const gap = Math.min(canvas.height / (strings.length + 0.45), 62);
  for (const [idx, str] of strings.entries()) {
    c.font =
      (idx ? "400 " : "700 ") +
      Math.round(gap * (idx ? 0.61 : 0.77)) +
      "px system-ui, sans-serif";
    c.fillStyle = idx ? "#354554" : "#101d2a";
    c.fillText(
      str,
      center ? canvas.width / 2 : 16,
      canvas.height / 2 + gap * (idx - (strings.length - 1) / 2),
      canvas.width - 32,
    );
  }
  if (!center) {
    c.fillStyle = "#aab6be";
    c.fillRect(0, canvas.height - 2, canvas.width, 2);
  }
  return canvas.toDataURL("image/png");
}
async function documentPdf(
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
            width,
            compact ? 12 : 16,
            [values[first], values[second]],
            true,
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
              (l.issueMethod === "pick" ? "工单领料" : "报工扣料") +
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
            (byId(data.lines, op.lineId)?.name ?? "待排产") +
            "     计划 " +
            op.planQty +
            " " +
            item?.unit,
          detail:
            op.qrCode +
            "      良品 __________    不良 __________    签名 __________",
          qr: op.qrCode,
        }));
    const pages = Math.max(1, Math.ceil(entries.length / max));
    for (let i = 0; i < pages; i++) {
      const items = entries.slice(i * max, (i + 1) * max);
      if (!items.length)
        items.push({
          name: materials ? "无用料明细" : "无工序任务",
          detail: "",
          qr: "",
        });
      sheets.push({
        head: image(width - 48, 34, [
          data.settings[0].factoryName +
            "  /  " +
            (materials ? "用料清单" : "工单流转卡"),
          o.no +
            "    " +
            item?.code +
            "    " +
            item?.name +
            "    " +
            item?.spec,
          "计划 " +
            o.planQty +
            " " +
            item?.unit +
            "    交期 " +
            date(o.planEnd),
        ]),
        code: o.no,
        items,
        foot: image(width - 16, 10, [
          "制单 __________        复核 __________        " +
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
                ? image(textWidth, 24, [s.items[i].name, s.items[i].detail])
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
    documentPdf(d, orders, template, first, second, controller.signal)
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
  }, [order, template, first, second, d]);
  useEffect(() => {
    setPng(undefined);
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
          setError("无法生成预览，请下载 PDF 查看。" + String(err));
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdf, page, label]);
  if (!template || !orders.length || orders.length !== batch.length)
    return <div className="panel">请选择可访问的工单和打印模板。</div>;
  return (
    <section className="stack">
      <div className="panel toolbar apart">
        <div className="toolbar">
          <Button
            variant="outline"
            className="icon-btn"
            aria-label="返回工单"
            onClick={() => go("/production/work-orders")}
          >
            <ArrowLeft />
          </Button>
          <h2>打印模板</h2>
          <span className="muted">已选 {orders.length} 张工单</span>
        </div>
        <div className="toolbar">
          <Button
            variant="outline"
            disabled={!pdf}
            onClick={() => {
              if (!pdf) return;
              const link = document.createElement("a");
              link.href = pdf.url;
              link.download = template.name + "-" + orders[0].no + ".pdf";
              link.click();
            }}
          >
            <Download />
            下载 PDF
          </Button>
          <Button
            variant="default"
            className="primary"
            disabled={!pdf || !ready}
            onClick={() => frame.current?.contentWindow?.print()}
          >
            <Printer />
            直接打印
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
          <h3>选择模板</h3>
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
              {t.name}
            </Button>
          ))}
          {!orderId && (
            <Label>
              预览工单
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
                第一行取值
                <SelectField
                  value={first}
                  onValueChange={(next) => setFirst(next)}
                >
                  {Object.entries(fields).map(([k, v]) => (
                    <Choice key={k} value={k}>
                      {v}
                    </Choice>
                  ))}
                </SelectField>
              </Label>
              <Label>
                第二行取值
                <SelectField
                  value={second}
                  onValueChange={(next) => setSecond(next)}
                >
                  {Object.entries(fields).map(([k, v]) => (
                    <Choice key={k} value={k}>
                      {v}
                    </Choice>
                  ))}
                </SelectField>
              </Label>
              {has(d, "admin") && (
                <Button
                  variant="outline"
                  onClick={() =>
                    run("template", {
                      id: template._id,
                      line1Field: first,
                      line2Field: second,
                    })
                  }
                >
                  <Save />
                  保存模板
                </Button>
              )}
              <p className="muted">扫描工单二维码，选择工序进行报工。</p>
            </>
          ) : (
            <p className="muted">
              {template.kind === "materialList"
                ? "按工单创建时的用料清单计算物料需求量。"
                : "扫描顶部工单码查看任务，扫描行尾工序码直接进入该工序。"}
            </p>
          )}
        </aside>
        <div className="panel stack" style={{ flex: "3 1 560px", minWidth: 0 }}>
          <div className="toolbar apart">
            <h3>模板效果预览</h3>
            {pdf && (
              <div className="toolbar">
                <Button
                  variant="outline"
                  disabled={page <= 1}
                  aria-label="上一页"
                  onClick={() => setPage(page - 1)}
                >
                  <ChevronLeft />
                </Button>
                {page} / {pdf.count}
                <Button
                  variant="outline"
                  disabled={page >= pdf.count}
                  aria-label="下一页"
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
              <p role="alert">{error}</p>
            ) : png ? (
              <img
                src={png}
                alt={template.name + "预览"}
                style={{
                  width: "100%",
                  maxWidth: label ? 310 : 520,
                  boxShadow: "0 3px 16px #102b4217",
                }}
              />
            ) : (
              <p role="status">正在生成预览…</p>
            )}
          </div>
          {pdf && (
            <iframe
              ref={frame}
              title="打印文件"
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
