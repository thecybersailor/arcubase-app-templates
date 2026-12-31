import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Badge, Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card, Textarea } from "../components/blocks.js";
import { Input } from "../components/ui/input.js";
import { errorMessage, STATUS_META, formatDateTime } from "../lib/format.js";
import { useI18n } from "../i18n.js";

export function EventsPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { locale } = useI18n();
  const [tab, setTab] = useState<"calendar" | "mine" | "review">("calendar");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const events = useQuery(api.events.listPublished, {});
  const mine = useQuery(api.events.myEvents, tab === "mine" ? {} : "skip");
  const pending = useQuery(
    api.events.listPendingReview,
    tab === "review" && session.permissions["chamber.event.review"]?.allowed ? {} : "skip",
  );
  const feed = useQuery(
    api.events.listFeed,
    selectedId ? { eventId: selectedId as never } : "skip",
  );
  const regs = useQuery(
    api.events.listRegistrations,
    selectedId ? { eventId: selectedId as never } : "skip",
  );
  const createEvent = useMutation(api.events.create);
  const reviewEvent = useMutation(api.events.review);
  const register = useMutation(api.events.register);
  const decideReg = useMutation(api.events.decideRegistration);
  const interact = useMutation(api.events.interact);
  const [form, setForm] = useState({
    title: "",
    summary: "",
    description: "",
    location: "",
    startsAt: "",
    endsAt: "",
    requireRegistrationReview: true,
    tags: "线下,对接",
  });
  const canReview = Boolean(session.permissions["chamber.event.review"]?.allowed);
  const rows = tab === "calendar" ? events : tab === "review" ? pending : [];

  if (events === undefined) return <Loading variant="rows" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button variant={tab === "calendar" ? "default" : "outline"} onClick={() => setTab("calendar")}>活动日历</Button>
        <Button variant={tab === "mine" ? "default" : "outline"} onClick={() => setTab("mine")}>我的活动</Button>
        {canReview && <Button variant={tab === "review" ? "default" : "outline"} onClick={() => setTab("review")}>待审核</Button>}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        <div className="space-y-3">
          {tab === "mine" ? (
            mine === undefined ? <Loading variant="rows" /> : (
              <>
                <Card>
                  <h3 className="mb-2 text-sm font-semibold">我发起的</h3>
                  {mine.owned.length === 0 ? <EmptyState title="还没有发起活动" /> : mine.owned.map((event) => (
                    <button key={event._id} type="button" className="mb-2 block w-full rounded-xl border border-stone-100 p-3 text-left" onClick={() => setSelectedId(event._id)}>
                      <div className="font-medium">{event.title}</div>
                      <div className="text-xs text-stone-500">{formatDateTime(locale, event.startsAt)} · {(STATUS_META[event.status] ?? STATUS_META.draft).label}</div>
                    </button>
                  ))}
                </Card>
                <Card>
                  <h3 className="mb-2 text-sm font-semibold">我报名的</h3>
                  {mine.registrations.length === 0 ? <EmptyState title="还没有报名" /> : mine.registrations.map((reg) => (
                    <div key={reg._id} className="mb-2 rounded-xl border border-stone-100 p-3 text-sm">
                      活动 {String(reg.eventId).slice(-6)} · {(STATUS_META[reg.status] ?? STATUS_META.pending).label}
                    </div>
                  ))}
                </Card>
              </>
            )
          ) : rows === undefined ? <Loading variant="rows" /> : rows.length === 0 ? (
            <EmptyState title="暂无活动" description="发布活动后会出现在日历中。" />
          ) : rows.map((event) => (
            <Card key={event._id} className="space-y-3">
              <div className="flex flex-wrap gap-2">
                {(STATUS_META[event.status] ? <Badge className={STATUS_META[event.status].cls}>{STATUS_META[event.status].label}</Badge> : null)}
                {event.pinned && <Badge className="border-amber-200 bg-amber-50 text-amber-700">推荐</Badge>}
                {event.tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}
              </div>
              <div>
                <h3 className="text-base font-semibold">{event.title}</h3>
                <p className="mt-1 text-sm text-stone-600">{event.summary}</p>
                <p className="mt-2 text-xs text-stone-500">{formatDateTime(locale, event.startsAt)}{event.location ? " · " + event.location : ""}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {tab === "calendar" && (
                  <>
                    <Button size="sm" onClick={() => void register({ eventId: event._id, answers: [{ key: "phone", value: "13800000000" }] }).then(() => onNotify("success", "报名已提交")).catch((e) => onNotify("error", errorMessage(e)))}>报名参加</Button>
                    <Button size="sm" variant="outline" onClick={() => { setSelectedId(event._id); void interact({ eventId: event._id, kind: "like" }); }}>点赞</Button>
                    <Button size="sm" variant="outline" onClick={() => { setSelectedId(event._id); void interact({ eventId: event._id, kind: "comment", body: "期待现场交流" }).then(() => onNotify("success", "已留言")); }}>留言</Button>
                  </>
                )}
                {tab === "review" && (
                  <>
                    <Button size="sm" onClick={() => void reviewEvent({ eventId: event._id, decision: "approve", pinned: true }).then(() => onNotify("success", "已通过")).catch((e) => onNotify("error", errorMessage(e)))}>通过</Button>
                    <Button size="sm" variant="outline" onClick={() => void reviewEvent({ eventId: event._id, decision: "reject", rejectReason: "请完善活动说明" }).then(() => onNotify("success", "已驳回")).catch((e) => onNotify("error", errorMessage(e)))}>驳回</Button>
                  </>
                )}
                <Button size="sm" variant="ghost" onClick={() => setSelectedId(event._id)}>详情</Button>
              </div>
            </Card>
          ))}
          {selectedId && (
            <Card className="space-y-3">
              <h3 className="text-sm font-semibold">互动与报名</h3>
              <div className="space-y-2">
                {(feed ?? []).map((item) => (
                  <div key={item._id} className="rounded-lg bg-stone-50 px-3 py-2 text-sm">
                    <span className="font-medium">{item.memberNameSnapshot}</span> · {item.kind}
                    {item.body ? "：" + item.body : ""}
                  </div>
                ))}
              </div>
              <div className="space-y-2">
                {(regs ?? []).map((reg) => (
                  <div key={reg._id} className="flex items-center justify-between rounded-lg border border-stone-100 px-3 py-2 text-sm">
                    <span>{reg.memberNameSnapshot} · {(STATUS_META[reg.status] ?? STATUS_META.pending).label}</span>
                    {reg.status === "pending" && (
                      <Button size="xs" onClick={() => void decideReg({ registrationId: reg._id, decision: "approve" }).then(() => onNotify("success", "已通过报名"))}>通过报名</Button>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
        <Card className="h-fit space-y-3">
          <h2 className="text-sm font-semibold">发起活动</h2>
          <Input placeholder="标题" value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
          <Input placeholder="摘要" value={form.summary} onChange={(e) => setForm((p) => ({ ...p, summary: e.target.value }))} />
          <Textarea placeholder="详细说明" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          <Input placeholder="地点" value={form.location} onChange={(e) => setForm((p) => ({ ...p, location: e.target.value }))} />
          <Input type="datetime-local" value={form.startsAt} onChange={(e) => setForm((p) => ({ ...p, startsAt: e.target.value }))} />
          <Input type="datetime-local" value={form.endsAt} onChange={(e) => setForm((p) => ({ ...p, endsAt: e.target.value }))} />
          <Input placeholder="标签，逗号分隔" value={form.tags} onChange={(e) => setForm((p) => ({ ...p, tags: e.target.value }))} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.requireRegistrationReview} onChange={(e) => setForm((p) => ({ ...p, requireRegistrationReview: e.target.checked }))} />
            报名需要审核
          </label>
          <Button
            disabled={!form.title || !form.summary || !form.description || !form.startsAt || !form.endsAt}
            onClick={() =>
              void createEvent({
                title: form.title,
                summary: form.summary,
                description: form.description,
                location: form.location || undefined,
                startsAt: new Date(form.startsAt).getTime(),
                endsAt: new Date(form.endsAt).getTime(),
                requireRegistrationReview: form.requireRegistrationReview,
                tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
                autoPublish: canReview,
              })
                .then(() => {
                  onNotify("success", "活动已提交");
                  setForm({ title: "", summary: "", description: "", location: "", startsAt: "", endsAt: "", requireRegistrationReview: true, tags: "线下,对接" });
                })
                .catch((e) => onNotify("error", errorMessage(e)))
            }
          >
            提交活动
          </Button>
        </Card>
      </div>
    </div>
  );
}
