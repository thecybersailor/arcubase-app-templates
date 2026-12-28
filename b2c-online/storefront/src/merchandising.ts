import type { Catalog, Product, Variant, Line, Store } from "./store"

export function collectionLabel(title: string, t: Store["t"]) {
  const labels = [
    ["Coffee & Tea", "咖啡与茶"],
    ["Tableware", "餐桌器皿"],
    ["Drinkware", "随行水具"],
    ["New Arrivals", "新品上架"],
  ]
  const pair = labels.find(([en, zh]) => title === en || title === zh)
  return pair ? t(pair[0], pair[1]) : title
}

export function summary(text: string) {
  return text
    .replace(/!\[([^\]\n]*)\]\([^\n)]*\)/g, "$1")
    .replace(/^\s*(?:[-*]|\d+\.)\s+/gm, "")
    .replace(/\*\*|\||:?-{3,}:?/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

export function localize(p: Product, zh: boolean, contents: Catalog["sharedContents"] = []) {
  const matches = (row: { locale: string }) => row.locale.split("-")[0].toLowerCase() === (zh ? "zh" : "en")
  const translation = p.details?.translations?.find(matches)
  type Block = { title: string; content: string }
  const shared: Record<"sizeGuide" | "section" | "guarantee", Block[]> = {
    sizeGuide: [],
    section: [],
    guarantee: [],
  }
  for (const ref of p.details?.sharedContent ?? []) {
    const block = contents.find((item) => item._id === ref.contentId)
    if (!block) continue
    const translated = block.translations?.find(matches)
    shared[ref.placement].push({
      title: translated?.title || block.title,
      content: translated?.content || block.content,
    })
  }
  return {
    title: translation?.title || p.title,
    description: translation?.description || p.description,
    subtitle: translation?.subtitle || p.details?.subtitle,
    shared,
    option: (source: string, option?: string) =>
      translation?.options?.find((o) => o.option === option && o.source === source)?.text ||
      translation?.options?.find((o) => !o.option && o.source === source)?.text ||
      source,
  }
}

export function optionVariant(
  options: Product["options"],
  variants: Variant[],
  selected: Variant,
  index: number,
  value: string,
  available: (v: Variant) => boolean,
) {
  const current = (name: string) => selected.selectedOptions.find((o) => o.name === name)?.value
  const matches = variants.filter((v) =>
    options
      .slice(0, index + 1)
      .every(({ name }, i) =>
        v.selectedOptions.some((o) => o.name === name && o.value === (i === index ? value : current(name))),
      ),
  )
  // Earlier dimensions constrain later ones. Preserve a valid suffix before choosing a new one.
  return (
    matches.find((v) =>
      v.selectedOptions.every((o) => o.name === options[index].name || o.value === current(o.name)),
    ) ??
    matches.find(available) ??
    matches[0]
  )
}

export function mediaUrl(path: string) {
  const endpoint = process.env.NEXT_PUBLIC_ARCUBASE_URL
  return endpoint && path.startsWith("/v1/storage/public/") ? endpoint.replace(/\/+$/, "") + path : path
}

type Media = NonNullable<NonNullable<Product["details"]>["media"]>[number]
export function gallery(p: Product, v?: Variant) {
  const media: Media[] = p.details?.media?.length
    ? p.details.media
    : p.imageUrls.map((url) => ({ url, kind: "image", alt: "" }))
  const visible = media.filter(
    (m) => !m.option || v?.selectedOptions.some((o) => o.name === m.option && o.value === m.value),
  )
  const url = v?.imageUrl
  const photos = !url
    ? visible
    : [
        media.find((m) => m.url === url) ?? { url, kind: "image" as const, alt: "" },
        ...visible.filter((m) => m.url !== url),
      ]
  return photos.map((photo: Media) => ({
    ...photo,
    url: mediaUrl(photo.url),
    ...(photo.poster && { poster: mediaUrl(photo.poster) }),
  }))
}
export function variantImage(product?: Product, variant?: Variant) {
  if (!product || !variant) return ""
  const photos = gallery(product, variant)
  return (
    photos.find((m) => m.kind === "image" && (m.url === mediaUrl(variant.imageUrl ?? "") || m.option))?.url ??
    photos.find((m) => m.kind === "image")?.url ??
    ""
  )
}
export function categoryPaths(path?: string) {
  return (
    path
      ?.split("/")
      .map((part) => part.trim())
      .map((_, index, parts) => parts.slice(0, index + 1).join(" / ")) ?? []
  )
}
export function matchesDestination(
  { variant, selection }: Pick<Line, "variant" | "selection">,
  country: string,
) {
  const selected = selection?.country
  return (
    selected === country ||
    (!selection?.service &&
      !variant?.rules?.markets?.some((m) => m.country === selected || m.country === country))
  )
}
