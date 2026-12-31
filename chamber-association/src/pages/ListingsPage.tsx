import { useMemo, useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Badge, Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card, Textarea } from "../components/blocks.js";
import { Input } from "../components/ui/input.js";
import { NativeSelect } from "../components/ui/native-select.js";
import { errorMessage, LISTING_KIND_LABELS, STATUS_META, formatDateTime } from "../lib/format.js";
import { useI18n } from "../i18n.js";

export function ListingsPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { locale } = useI18n();
  const [kind, setKind] = useState<"all" | "supply" | "demand" | "enterprise">("all");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"market" | "mine" | "review">("market");
  const categories = useQuery(api.listings.listCategories, {});
  const published = useQuery(api.listings.listPublished, {
    kind: kind === "all" ? undefined : kind,
    q: q.trim() || undefined,
  });
  const mine = useQuery(api.listings.myListings, tab === "mine" ? {} : "skip");
  const pending = useQuery(
    api.listings.listPendingReview,
    tab === "review" && session.permissions["chamber.listing.review"]?.allowed ? {} : "skip",
  );
  const stats = useQuery(api.listings.hotStats, {});
  const createListing = useMutation(api.listings.create);
  const reviewListing = useMutation(api.listings.review);
  const requestMatch = useMutation(api.listings.requestMatch);
  const [form, setForm] = useState({
    kind: "supply" as "supply" | "demand" | "enterprise",
    title: "",
    description: "",
    industryCategoryId: "",
    priceText: "",
    quantityText: "",
    paymentMethod: "",
    urgent: false,
  });
  const [busy, setBusy] = useState(false);
  const canReview = Boolean(session.permissions["chamber.listing.review"]?.allowed);
  const rows = tab === "market" ? published : tab === "mine" ? mine : pending;
  const categoryOptions = useMemo(() => categories ?? [], [categories]);

  async function onCreate() {
    setBusy(true);
    try {
      await createListing({
        kind: form.kind,
        title: form.title,
        description: form.description,
        industryCategoryId: form.industryCategoryId ? (form.industryCategoryId as never) : undefined,
        priceText: form.priceText || undefined,
        quantityText: form.quantityText || undefined,
        paymentMethod: form.paymentMethod || undefined,
        urgent: form.urgent,
        submit: true,
      });
      setForm({
        kind: "supply",
        title: "",
        description: "",
        industryCategoryId: "",
        priceText: "",
        quantityText: "",
        paymentMethod: "",
        urgent: false,
      });
      onNotify("success", "供需已提交");
      setTab("mine");
    } catch (err) {
      onNotify("error", errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (published === undefined || categories === undefined) return <Loading variant="rows" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button variant={tab === "market" ? "default" : "outline"} onClick={() => setTab("market")}>供需市场</Button>
        <Button variant={tab === "mine" ? "default" : "outline"} onClick={() => setTab("mine")}>我的供需</Button>
        {canReview && <Button variant={tab === "review" ? "default" : "outline"} onClick={() => setTab("review")}>待审核</Button>}
      </div>
      {stats && (
        <div className="grid gap-3 sm:grid-cols-4">
          <Card className="p-4"><div className="text-xs text-stone-500">已发布</div><div className="text-xl font-semibold">{stats.publishedCount}</div></Card>
          <Card className="p-4"><div className="text-xs text-stone-500">供方</div><div className="text-xl font-semibold">{stats.byKind.supply}</div></Card>
          <Card className="p-4"><div className="text-xs text-stone-500">需求</div><div className="text-xl font-semibold">{stats.byKind.demand}</div></Card>
          <Card className="p-4"><div className="text-xs text-stone-500">对接成功</div><div className="text-xl font-semibold">{stats.completedMatches}</div></Card>
        </div>
      )}
      {tab === "market" && (
        <Card className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="搜索供需、企业..." value={q} onChange={(e) => setQ(e.target.value)} />
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="all">全部分类</option>
              <option value="supply">供方市场</option>
              <option value="demand">需求市场</option>
              <option value="enterprise">企业展示</option>
            </NativeSelect>
          </div>
        </Card>
      )}
      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3">
          {rows === undefined ? <Loading variant="rows" /> : rows.length === 0 ? (
            <EmptyState title="暂无记录" description="换个筛选条件，或发布新的供需信息。" />
          ) : rows.map((item) => {
            const status = STATUS_META[item.status] ?? STATUS_META.draft;
            return (
              <Card key={item._id} className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{LISTING_KIND_LABELS[item.kind]}</Badge>
                  <Badge className={status.cls}>{status.label}</Badge>
                  {item.urgent && <Badge className="border-rose-200 bg-rose-50 text-rose-700">紧急</Badge>}
                  {item.pinned && <Badge className="border-amber-200 bg-amber-50 text-amber-700">置顶</Badge>}
                </div>
                <div>
                  <h3 className="text-base font-semibold text-stone-900">{item.title}</h3>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-stone-600">{item.description}</p>
                </div>
                <div className="grid gap-1 text-xs text-stone-500 sm:grid-cols-2">
                  <div>价格：{item.priceText || "-"}</div>
                  <div>数量：{item.quantityText || "-"}</div>
                  <div>付款：{item.paymentMethod || "-"}</div>
                  <div>行业：{item.industryName || "-"}</div>
                  <div>发布人：{item.ownerNameSnapshot}</div>
                  <div>更新：{formatDateTime(locale, item.updatedAt)}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {tab === "market" && item.ownerMemberId !== session.member._id && (
                    <Button size="sm" onClick={() => void requestMatch({ listingId: item._id, note: "希望进一步沟通合作" }).then(() => onNotify("success", "已发送对接申请")).catch((err) => onNotify("error", errorMessage(err)))}>申请对接</Button>
                  )}
                  {tab === "review" && (
                    <>
                      <Button size="sm" onClick={() => void reviewListing({ listingId: item._id, decision: "approve", pinned: item.urgent }).then(() => onNotify("success", "已通过")).catch((err) => onNotify("error", errorMessage(err)))}>通过</Button>
                      <Button size="sm" variant="outline" onClick={() => void reviewListing({ listingId: item._id, decision: "reject", rejectReason: "请补充合作细节后重提" }).then(() => onNotify("success", "已驳回")).catch((err) => onNotify("error", errorMessage(err)))}>驳回</Button>
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
        <Card className="h-fit space-y-3">
          <h2 className="text-sm font-semibold">发布供需</h2>
          <NativeSelect value={form.kind} onChange={(e) => setForm((prev) => ({ ...prev, kind: e.target.value as typeof form.kind }))}>
            <option value="supply">供方</option>
            <option value="demand">需求</option>
            <option value="enterprise">企业展示</option>
          </NativeSelect>
          <Input placeholder="标题" value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
          <Textarea placeholder="详细介绍" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          <NativeSelect value={form.industryCategoryId} onChange={(e) => setForm((p) => ({ ...p, industryCategoryId: e.target.value }))}>
            <option value="">选择行业</option>
            {categoryOptions.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
          </NativeSelect>
          <Input placeholder="价格" value={form.priceText} onChange={(e) => setForm((p) => ({ ...p, priceText: e.target.value }))} />
          <Input placeholder="数量" value={form.quantityText} onChange={(e) => setForm((p) => ({ ...p, quantityText: e.target.value }))} />
          <Input placeholder="付款方式" value={form.paymentMethod} onChange={(e) => setForm((p) => ({ ...p, paymentMethod: e.target.value }))} />
          <label className="flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={form.urgent} onChange={(e) => setForm((p) => ({ ...p, urgent: e.target.checked }))} />
            标记为紧急
          </label>
          <Button disabled={busy || !form.title.trim() || !form.description.trim()} onClick={() => void onCreate()}>提交发布</Button>
        </Card>
      </div>
    </div>
  );
}
