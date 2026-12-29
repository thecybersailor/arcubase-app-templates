import { usePendingAction, LoadingRows } from "./feedback"
import { useState, useEffect, type FormEvent } from "react"
import type { Context, Doc } from "./ui"
import { uploadMedia } from "./lib/productUpload"
import { publicMediaUrl } from "./lib/media"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

type Props = {
  context: Context
  call: (name: string, args: Record<string, unknown>) => Promise<Doc<"banners">[]>
  zh: boolean
}
function local(ts?: number) {
  if (ts === undefined) return ""
  const date = new Date(ts)
  return new Date(ts - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function Banners({ call, context, zh }: Props) {
  const t = (en: string, cn: string) => (zh ? cn : en)
  const [rows, set] = useState<Doc<"banners">[]>()
  const [edit, select] = useState<Doc<"banners"> | "new">()
  const { busy, pending, begin, finish } = usePendingAction()
  const [error, fail] = useState(false)
  const record = edit === "new" ? undefined : edit
  async function load() {
    set(await call("experience.banners", {}))
  }
  useEffect(() => {
    void load().catch(() => fail(true))
  }, [call])
  async function run(key: string, action?: () => Promise<unknown>) {
    if (!begin(key)) return
    fail(false)
    try {
      if (action) await action()
      await load()
      select(undefined)
    } catch {
      fail(true)
    } finally {
      finish()
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const field = (key: string) => String(data.get(key) ?? "").trim()
    const timestamp = (key: string) => (field(key) ? new Date(field(key)).getTime() : undefined)
    await run("save", async () => {
      const file = data.get("image") as File
      const photo = file.size ? (await uploadMedia(context.run, file)).url : field("photo")
      await call("experience.saveBanner", {
        id: record?._id,
        title: field("title"),
        caption: field("caption"),
        label: field("label"),
        url: field("url"),
        position: BigInt(field("position")),
        photo,
        enabled: data.has("enabled"),
        startsAt: timestamp("start"),
        endsAt: timestamp("end"),
      })
    })
  }
  if (!rows)
    return error ? (
      <div role="alert">
        {t("Could not load banners.", "横幅加载失败。")}
        <Button
          variant="link"
          disabled={busy}
          aria-busy={pending === "retry"}
          onClick={() => void run("retry")}
        >
          {t("Retry", "重试")}
        </Button>
      </div>
    ) : (
      <LoadingRows />
    )
  return (
    <div className="grid gap-4">
      {error && (
        <p role="alert">
          {t(
            "Check the schedule, image and destination and try again.",
            "请核对展示时间、图片与目标页面后重试。",
          )}
        </p>
      )}
      {edit ? (
        <Card className="pad">
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" key={record?._id ?? "new"}>
            <label>
              {t("Title", "标题")}
              <Input required name="title" defaultValue={record?.title} />
            </label>
            <label>
              {t("Caption", "副标题")}
              <Input name="caption" defaultValue={record?.caption} />
            </label>
            <label>
              {t("Link label", "按钮文字")}
              <Input
                required
                name="label"
                defaultValue={record?.label ?? t("Shop now", "立即选购")}
              />
            </label>
            <label>
              {t("Destination", "目标页面")}
              <select
                className="block w-full border rounded-md h-9"
                name="url"
                defaultValue={record?.url}
              >
                <option value="/collections/all">{t("All products", "全部商品")}</option>
                {context.data.collections
                  .filter((c) => c.published)
                  .map((c) => (
                    <option key={c._id} value={"/collections/" + encodeURIComponent(c.handle)}>
                      {c.title}
                    </option>
                  ))}
                {context.data.products
                  .filter((p) => p.status === "active" && p.handle)
                  .map((p) => (
                    <option key={p._id} value={"/products/" + encodeURIComponent(p.handle)}>
                      {p.title}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              {t("Image URL", "图片地址")}
              <Input name="photo" defaultValue={record?.photo} />
            </label>
            <label>
              {t("Or upload an image", "或上传图片")}
              <Input type="file" name="image" accept="image/png,image/jpeg,image/webp" />
            </label>
            <label>
              {t("Starts at (local time)", "开始展示（本地时间）")}
              <Input type="datetime-local" name="start" defaultValue={local(record?.startsAt)} />
            </label>
            <label>
              {t("Ends at (local time)", "结束展示（本地时间）")}
              <Input type="datetime-local" name="end" defaultValue={local(record?.endsAt)} />
            </label>
            <label>
              {t("Position", "排序")}
              <Input
                name="position"
                type="number"
                min={0}
                required
                defaultValue={String(record?.position ?? rows.length + 1)}
              />
            </label>
            <label className="self-end">
              <input type="checkbox" name="enabled" defaultChecked={record?.enabled ?? true} />{" "}
              {t("Published", "已发布")}
            </label>
            <div className="flex gap-3">
              <Button disabled={busy} aria-busy={pending === "save"}>
                {t("Save", "保存")}
              </Button>
              <Button
                variant="outline"
                type="button"
                disabled={busy}
                onClick={() => select(undefined)}
              >
                {t("Cancel", "取消")}
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p>
              {t(
                "The storefront uses the theme banners when none are active.",
                "没有在展示期内的已发布横幅时，店铺展示主题默认横幅。",
              )}
            </p>
            <Button disabled={busy} onClick={() => select("new")}>
              {t("Add banner", "新增横幅")}
            </Button>
          </div>
          {rows.map((b) => (
            <Card key={b._id} className="pad flex flex-row flex-wrap gap-4 items-center">
              <img
                src={publicMediaUrl(b.photo)}
                alt=""
                className="w-36 aspect-video object-cover rounded"
              />
              <div className="grow">
                <strong>
                  {String(b.position)} · {b.title}
                </strong>
                <p>
                  {b.enabled ? t("Published", "已发布") : t("Hidden", "隐藏")} ·{" "}
                  {local(b.startsAt) || t("Immediately", "立即")} —{" "}
                  {local(b.endsAt) || t("No end date", "长期有效")}
                </p>
              </div>
              <Button variant="outline" disabled={busy} onClick={() => select(b)}>
                {t("Edit", "编辑")}
              </Button>
              <Button
                variant="ghost"
                aria-busy={pending === b._id}
                disabled={busy}
                onClick={() => {
                  if (confirm(t("Remove banner?", "确定删除此横幅？")))
                    void run(b._id, () => call("experience.removeBanner", { id: b._id }))
                }}
              >
                {t("Remove", "删除")}
              </Button>
            </Card>
          ))}
        </>
      )}
    </div>
  )
}
