import { v, type Infer } from "arcubase/values"
import { check } from "./access.js"

export const attachment = v.object({ name: v.string(), data: v.string() })
export function checkAttachment(file: Infer<typeof attachment>, kind: "image" | "invoice") {
  check(file.name.trim() && file.name.length <= 160 && !/[/\\\x00-\x1f]/.test(file.name), "Invalid file name")
  const [header, body, extra] = file.data.split(",")
  check(
    !extra &&
      file.data.indexOf(",", header.length + 1) < 0 &&
      body &&
      body.length >= 12 &&
      body.length <= 520000 &&
      body.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(body),
    "Invalid file data or size",
  )
  check(
    kind === "invoice"
      ? header === "data:application/pdf;base64" && body.startsWith("JVBERi0")
      : (header === "data:image/png;base64" && body.startsWith("iVBORw0KGgo")) ||
          (header === "data:image/jpeg;base64" && body.startsWith("/9j/")) ||
          (header === "data:image/webp;base64" &&
            body.startsWith("UklGR") &&
            body.slice(12, 16) === "RUJQ" &&
            body[11] === "X"),
    "Unsupported file format",
  )
}
