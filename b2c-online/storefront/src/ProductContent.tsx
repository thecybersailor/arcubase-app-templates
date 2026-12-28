import { useRef, useState, type ReactNode } from "react"
import { ChevronLeft, ChevronRight, ImageIcon, Play, X, ZoomIn } from "lucide-react"
import type { Product, Variant, Store } from "./store"
import { gallery, mediaUrl, localize } from "./merchandising"

function bold(text: string) {
  return text
    .split(/(\*\*[^*]+\*\*)/)
    .map((part, i) => (i % 2 ? <strong key={i}>{part.slice(2, -2)}</strong> : part))
}

// Construct only supported elements. Never pass merchant-authored HTML to the DOM.
export function RichText({ text }: { text: string }) {
  const lines = text.split(/\r?\n/).map((s) => s.trim())
  const parts: ReactNode[] = []
  const cells = (line: string) =>
    line
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((s) => s.trim())
  for (let i = 0; i < lines.length; ) {
    const key = i
    const row = lines[i++]
    if (!row) continue
    const image = /^!\[([^\]]*)\]\((\S+)\)$/.exec(row)
    if (image && /^(?:https:\/\/|\/(?![\/\\])|data:image\/(?:png|jpeg|webp|gif);base64,)/i.test(image[2])) {
      parts.push(<img key={key} alt={image[1]} src={mediaUrl(image[2])} loading="lazy" />)
    } else if (
      row.includes("|") &&
      lines[i]?.includes("|") &&
      cells(lines[i]).every((cell) => /^:?-{3,}:?$/.test(cell))
    ) {
      i++
      const body: string[][] = []
      while (lines[i]?.includes("|")) body.push(cells(lines[i++]))
      parts.push(
        <div key={key} className="fs-table">
          <table>
            <thead>
              <tr>
                {cells(row).map((cell, j) => (
                  <th key={j}>{bold(cell)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, j) => (
                <tr key={j}>
                  {r.map((cell, k) => (
                    <td key={k}>{bold(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
    } else if (/^([-*]|\d+\.)\s+/.test(row)) {
      const List = /^\d/.test(row) ? "ol" : "ul"
      const marker = List === "ol" ? /^\d+\.\s+/ : /^[-*]\s+/
      const items = [row]
      while (marker.test(lines[i])) items.push(lines[i++])
      parts.push(
        <List key={key}>
          {items.map((item, j) => (
            <li key={j}>{bold(item.replace(marker, ""))}</li>
          ))}
        </List>,
      )
    } else parts.push(<p key={key}>{bold(row)}</p>)
  }
  return <div className="fs-rich">{parts}</div>
}

export function Gallery({ p, v, store }: { p: Product; v?: Variant; store: Store }) {
  const { t, zh } = store
  const photos = gallery(p, v)
  const [photo, show] = useState(0)
  const index = photos[photo] ? photo : 0
  const active = photos[index]
  const zoom = useRef<HTMLDialogElement>(null)
  const alt = active?.alt || localize(p, zh).title
  return (
    <div className="fs-gallery">
      <div className="fs-photo">
        {active?.kind === "video" ? (
          <video
            key={active.url}
            controls
            playsInline
            preload="metadata"
            poster={active.poster}
            aria-label={alt}
            src={active.url}
          />
        ) : active ? (
          <button
            className="fs-zoom"
            aria-label={t("Enlarge image", "放大图片")}
            onClick={() => zoom.current?.showModal()}
          >
            <img src={active.url} alt={alt} />
            <ZoomIn />
          </button>
        ) : (
          <ImageIcon />
        )}
        {photos.length > 1 && (
          <>
            <button
              className="fs-prev"
              aria-label={t("Previous image", "上一张")}
              onClick={() => show((index + photos.length - 1) % photos.length)}
            >
              <ChevronLeft />
            </button>
            <button aria-label={t("Next image", "下一张")} onClick={() => show((index + 1) % photos.length)}>
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {photos.length > 1 && (
        <div className="fs-thumbs">
          {photos.map((m, i) => (
            <button
              key={i}
              aria-pressed={i === index}
              aria-label={m.alt || t("Photo ", "图片 ") + (i + 1)}
              onClick={() => show(i)}
            >
              {m.kind === "video" ? (
                <>
                  {m.poster && <img src={m.poster} alt="" />}
                  <Play />
                </>
              ) : (
                <img src={m.url} alt="" />
              )}
            </button>
          ))}
        </div>
      )}
      <dialog aria-label={alt} className="fs-lightbox" ref={zoom} onClick={() => zoom.current?.close()}>
        <button aria-label={t("Close image", "关闭图片")}>
          <X />
        </button>
        {active?.kind === "image" && <img alt={alt} src={active.url} />}
      </dialog>
    </div>
  )
}

export function Specifications({
  p,
  v,
  store,
  shared,
}: {
  shared: ReturnType<typeof localize>["shared"]
  p: Product
  v?: Variant
  store: Store
}) {
  const { catalog, t } = store
  const details = p.details
  const definitions = catalog.categories.find((c) => c.path === details?.category)?.definitions
  function table(params: { name: string; value: string }[], fallback: string) {
    const groups = new Map<string, { name: string; value: string }[]>()
    for (const { name, value } of params) {
      if (!value.trim()) continue
      const def = definitions?.find((d) => d.name === name)
      const group = def?.group || fallback
      if (!groups.has(group)) groups.set(group, [])
      groups.get(group)!.push({ name, value: [value, def?.unit].filter(Boolean).join(" ") })
    }
    return Array.from(groups, ([group, rows]) => (
      <table key={group}>
        <caption>{group}</caption>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ))
  }
  const rules = v?.rules
  const specs = [...(rules?.parameters ?? [])]
  if (rules?.weightGrams != null)
    specs.push({ name: t("Packed weight", "包装重量"), value: rules.weightGrams + " g" })
  if (rules?.origin) specs.push({ name: t("Country of origin", "原产国"), value: rules.origin })
  if (rules?.hsCode) specs.push({ name: t("HS code", "海关编码"), value: rules.hsCode })
  return (
    <div className="fs-specs">
      {specs.length > 0 && (
        <>
          <h3>
            {t("Selected variant", "所选规格")} · {v?.sku}
          </h3>
          {table(specs, t("Specifications", "规格参数"))}
        </>
      )}
      {table(details?.parameters ?? [], t("Product details", "商品参数"))}
      {rules?.bundle?.length ? (
        <>
          <h3>{t("Included in this set", "套装内容")}</h3>
          {rules.bundle.map((item) => {
            const variant = catalog.variants.find((v) => v._id === item.variantId)
            const product = catalog.products.find((p) => p._id === variant?.productId)
            return (
              <p key={item.variantId}>
                {product ? localize(product, store.zh).title : t("Item", "商品")} {variant?.sku} ×{" "}
                {item.quantity}
              </p>
            )
          })}
        </>
      ) : null}
      {[
        ...(details?.sections?.filter((s) => !s.hidden) ?? []),
        ...shared.section,
        ...(details?.guarantees ?? []),
        ...shared.guarantee,
      ].map((block, i) => (
        <details key={i}>
          <summary>{block.title}</summary>
          <RichText text={block.content} />
        </details>
      ))}
    </div>
  )
}
