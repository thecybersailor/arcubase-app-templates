export function publicMediaUrl(url: string) {
  const base = import.meta.env.VITE_ARCUBASE_URL;
  return base && url.startsWith("/v1/storage/public/")
    ? new URL(url, base).href
    : url;
}
