import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Badge, Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card, Textarea } from "../components/blocks.js";
import { Input } from "../components/ui/input.js";
import { errorMessage, LISTING_KIND_LABELS, STATUS_META } from "../lib/format.js";

export function MinePage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const data = useQuery(api.mine.dashboard, {});
  const rules = useQuery(api.mine.pointRules, {});
  const assistants = useQuery(api.assistants.list, {});
  const updatePrivacy = useMutation(api.directory.updatePrivacy);
  const redeem = useMutation(api.mine.redeem);
  const feedback = useMutation(api.mine.submitFeedback);
  const createAssistant = useMutation(api.assistants.create);
  const [assistantName, setAssistantName] = useState("");
  const [feedbackForm, setFeedbackForm] = useState({ subject: "", body: "" });

  if (data === undefined) return <Loading variant="rows" />;
  const profile = data.profile;

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-4">
        <Card className="p-4"><div className="text-xs text-stone-500">积分</div><div className="text-2xl font-semibold">{profile.pointsBalance}</div></Card>
        <Card className="p-4"><div className="text-xs text-stone-500">会费</div><div className="text-2xl font-semibold">{profile.duesStatus === "paid" ? "已缴纳" : profile.duesStatus}</div></Card>
        <Card className="p-4"><div className="text-xs text-stone-500">权益等级</div><div className="text-2xl font-semibold">{profile.membershipTier || "会员"}</div></Card>
        <Card className="p-4"><div className="text-xs text-stone-500">徽章</div><div className="text-2xl font-semibold">{data.badges.length}</div></Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">我的名片与隐私</h2>
          <div className="text-sm text-stone-700">
            <div className="text-lg font-semibold">{profile.realName}</div>
            <div>{profile.companyName} · {profile.title}</div>
            <div>{profile.industry} · {profile.region}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => void updatePrivacy({ showRealName: !profile.showRealName }).then(() => onNotify("success", "已更新隐私设置"))}>
              {profile.showRealName ? "隐藏真实姓名" : "显示真实姓名"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => void updatePrivacy({ showPhone: !profile.showPhone }).then(() => onNotify("success", "已更新隐私设置"))}>
              {profile.showPhone ? "隐藏电话" : "显示电话"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => void updatePrivacy({ directoryVisible: !profile.directoryVisible }).then(() => onNotify("success", "已更新通讯录可见性"))}>
              {profile.directoryVisible ? "移出通讯录" : "进入通讯录"}
            </Button>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">积分兑换</h2>
          <div className="flex flex-wrap gap-2">
            {(rules ?? []).map((rule) => (
              <Badge key={rule._id}>{rule.label} +{rule.points}</Badge>
            ))}
          </div>
          <Button
            onClick={() =>
              void redeem({ title: "会议室时段兑换", pointsSpent: 20 })
                .then(() => onNotify("success", "兑换申请已提交"))
                .catch((e) => onNotify("error", errorMessage(e)))
            }
          >
            兑换会议室（20 积分）
          </Button>
          {data.redemptions.length > 0 && (
            <div className="space-y-2">
              {data.redemptions.map((r) => (
                <div key={r._id} className="rounded-lg bg-stone-50 px-3 py-2 text-sm">{r.title} · -{r.pointsSpent} · {r.status}</div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">我的供需</h2>
          {data.listings.length === 0 ? <EmptyState title="还没有发布供需" /> : data.listings.map((item) => (
            <div key={item._id} className="rounded-xl border border-stone-100 px-3 py-2 text-sm">
              <Badge>{LISTING_KIND_LABELS[item.kind]}</Badge> {item.title}
              <span className="ml-2 text-xs text-stone-500">{(STATUS_META[item.status] ?? STATUS_META.draft).label}</span>
            </div>
          ))}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">我的活动 / 徽章</h2>
          <div className="flex flex-wrap gap-2">
            {data.badges.length === 0 ? <span className="text-sm text-stone-500">暂无徽章</span> : data.badges.map((b) => <Badge key={b._id}>{b.badgeKey}</Badge>)}
          </div>
          {data.events.map((event) => (
            <div key={event._id} className="rounded-xl border border-stone-100 px-3 py-2 text-sm">{event.title}</div>
          ))}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">我的员工（助理子账号）</h2>
          {(assistants ?? []).map((a) => (
            <div key={a._id} className="rounded-xl border border-stone-100 px-3 py-2 text-sm">
              助理 {a.assistantMemberId.slice(-6)} · {a.active ? "启用" : "停用"} · {a.permissions.join(", ")}
            </div>
          ))}
          <div className="flex gap-2">
            <Input placeholder="助理姓名" value={assistantName} onChange={(e) => setAssistantName(e.target.value)} />
            <Button
              onClick={() =>
                void createAssistant({
                  name: assistantName,
                  permissions: ["chamber.listing.create", "chamber.message.write"],
                })
                  .then(() => {
                    setAssistantName("");
                    onNotify("success", "助理已创建");
                  })
                  .catch((e) => onNotify("error", errorMessage(e)))
              }
            >
              添加助理
            </Button>
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">意见反馈</h2>
          <Input placeholder="主题" value={feedbackForm.subject} onChange={(e) => setFeedbackForm((p) => ({ ...p, subject: e.target.value }))} />
          <Textarea placeholder="反馈内容" value={feedbackForm.body} onChange={(e) => setFeedbackForm((p) => ({ ...p, body: e.target.value }))} />
          <Button
            onClick={() =>
              void feedback(feedbackForm)
                .then(() => {
                  setFeedbackForm({ subject: "", body: "" });
                  onNotify("success", "反馈已提交");
                })
                .catch((e) => onNotify("error", errorMessage(e)))
            }
          >
            提交反馈
          </Button>
        </Card>
      </div>
    </div>
  );
}
