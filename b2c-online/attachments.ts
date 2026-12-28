export type Attachment = { name: string; data: string }
export async function readAttachment(file: File, kind: "image" | "invoice"): Promise<Attachment> {
  const accepted = kind === "invoice" ? ["application/pdf"] : ["image/jpeg", "image/png", "image/webp"]
  if (!accepted.includes(file.type) || file.size === 0 || file.size > 390000)
    throw new Error(
      kind === "invoice" ? "Choose a PDF up to 390 KB." : "Choose a JPEG, PNG or WebP up to 390 KB.",
    )
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  return { name: file.name.replace(/[/\\\x00-\x1f]/g, "_").slice(-160), data }
}
