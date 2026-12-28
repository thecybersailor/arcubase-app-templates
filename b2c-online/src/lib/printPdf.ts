import "@fontsource/noto-sans-sc/400.css";
import { defineTemplate, renderBatch, repeat } from "@arcubase-packages/print";
import {
  printSheets,
  printLabels,
  type DocumentRequest,
  type PrintData,
} from "./printing";

type Label = ReturnType<typeof printLabels>["labels"][number];
type Sheet = ReturnType<typeof printSheets>[number];
const font = '"Noto Sans SC", sans-serif';

// Rasterize just the text rows so each PDF is independent of the printer's CJK fonts.
function image(width: number, height: number, rows: string[], center = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width * 10;
  canvas.height = height * 10;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textBaseline = "middle";
  ctx.textAlign = center ? "center" : "left";
  const gap = Math.min(60, (canvas.height - 20) / rows.length);
  rows.forEach((line, i) => {
    ctx.fillStyle = i === 0 ? "#102435" : "#384b5a";
    ctx.font = Math.floor(gap * (i === 0 ? 0.76 : 0.62)) + "px " + font;
    ctx.fillText(
      line,
      center ? canvas.width / 2 : 100,
      canvas.height / 2 + gap * (i - (rows.length - 1) / 2),
      canvas.width - (center ? 60 : 200),
    );
  });
  if (!center) {
    ctx.fillStyle = "#bcc8cc";
    ctx.fillRect(100, canvas.height - 2, canvas.width - 200, 2);
  }
  return canvas.toDataURL("image/png");
}

export async function labelPdf(labels: Label[], signal: AbortSignal) {
  await document.fonts.load(
    "40px " + font,
    labels.map((l) => l.title + l.sku).join(""),
  );
  signal.throwIfAborted();
  const template = defineTemplate<Label>({
    page: { mode: "card", width: 60, height: 40 },
    columns: [60],
    rows: [
      {
        height: 14,
        cells: [
          {
            type: "image",
            value: (l) => image(60, 14, [l.title, l.sku], true),
          },
        ],
      },
      {
        height: 24,
        cells: [
          {
            type: "barcode",
            barcodeFormat: "CODE128",
            showText: true,
            value: (l) => l.code,
            align: "center",
          },
        ],
      },
    ],
  });
  return renderBatch(template, labels, { signal });
}
export async function orderPdf(
  data: PrintData,
  request: DocumentRequest,
  t: (k: string) => string,
  signal: AbortSignal,
) {
  const sheets = printSheets(data, request, t);
  await document.fonts.load("40px " + font, JSON.stringify(sheets));
  signal.throwIfAborted();
  const template = defineTemplate<Sheet>({
    page: { mode: "document", width: 210, height: 297 },
    columns: [210],
    rows: [
      {
        height: 42,
        cells: [
          {
            type: "image",
            value: (s) => image(210, 42, [s.heading, ...s.info]),
          },
        ],
      },
      repeat(
        (s: Sheet) => s.lines,
        [
          {
            height: 17,
            cells: [
              {
                type: "image",
                value: (l) => image(210, 17, [l.title, l.detail]),
              },
            ],
          },
        ],
      ),
      ...(request.orders
        ? [
            {
              height: 20,
              cells: [
                {
                  type: "image" as const,
                  value: (s: Sheet) => image(210, 20, s.totals),
                },
              ],
            },
          ]
        : []),
    ],
  });
  return renderBatch(template, sheets, { signal });
}
