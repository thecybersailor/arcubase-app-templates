import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Badge, Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card } from "../components/blocks.js";
import { Input } from "../components/ui/input.js";
import { errorMessage } from "../lib/format.js";

export function DirectoryPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const [q, setQ] = useState("");
  const [industry, setIndustry] = useState("");
  const [region, setRegion] = useState("");
  const data = useQuery(api.directory.search, {
    q: q.trim() || undefined,
    industry: industry || undefined,
    region: region || undefined,
  });
  const pending = useQuery(
    api.directory.listPendingDirectory,
    session.permissions["chamber.directory.review"]?.allowed ? {} : "skip",
  );
  const tags = useQuery(api.directory.myContactTags, {});
  const setTag = useMutation(api.directory.setContactTag);
  const review = useMutation(api.directory.reviewDirectory);
  const send = useMutation(api.messages.send);
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);
  const card = useQuery(api.directory.card, activeMemberId ? { memberId: activeMemberId } : "skip");

  if (data === undefined) return <Loading variant="rows" />;

  return (
    <div className="space-y-5">
      <Card className="flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="按姓名、行业、地区搜索" value={q} onChange={(e) => setQ(e.target.value)} />
        <Input className="max-w-[10rem]" placeholder="行业" value={industry} onChange={(e) => setIndustry(e.target.value)} />
        <Input className="max-w-[10rem]" placeholder="地区" value={region} onChange={(e) => setRegion(e.target.value)} />
      </Card>
      {data.recommended.length > 0 && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold">同业推荐</h2>
          <div className="flex flex-wrap gap-2">
            {data.recommended.map((m) => (
              <button key={m.memberId} type="button" className="rounded-full border border-stone-200 px-3 py-1 text-sm" onClick={() => setActiveMemberId(m.memberId)}>
                {m.displayName} · {m.industry}
              </button>
            ))}
          </div>
        </Card>
      )}
      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <div className="space-y-3">
          {data.members.length === 0 ? (
            <EmptyState title="没有匹配的会员" description="调整筛选条件后再试。" />
          ) : data.members.map((m) => (
            <Card key={m.memberId} className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="font-semibold text-stone-900">{m.displayName}</div>
                <div className="mt-1 text-sm text-stone-600">{m.companyName || "-"} · {m.title || "会员"}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {m.industry && <Badge>{m.industry}</Badge>}
                  {m.region && <Badge>{m.region}</Badge>}
                  {m.membershipTier && <Badge className="border-violet-200 bg-violet-50 text-violet-700">{m.membershipTier}</Badge>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setActiveMemberId(m.memberId)}>名片</Button>
                <Button size="sm" variant="outline" onClick={() => void setTag({ contactMemberId: m.memberId, tag: "重点联系" }).then(() => onNotify("success", "已添加标签"))}>加标签</Button>
                <Button size="sm" onClick={() => void send({ toMemberId: m.memberId, body: "您好，想和您交流一下合作机会。" }).then(() => onNotify("success", "消息已发送")).catch((e) => onNotify("error", errorMessage(e)))}>发消息</Button>
              </div>
            </Card>
          ))}
        </div>
        <div className="space-y-3">
          <Card>
            <h2 className="mb-2 text-sm font-semibold">电子名片</h2>
            {!activeMemberId ? <EmptyState title="选择一位会员查看名片" /> : card === undefined ? <Loading variant="rows" /> : (
              <div className="space-y-2 text-sm">
                <div className="text-lg font-semibold">{card.displayName}</div>
                <div>{card.companyName} · {card.title}</div>
                <div>{card.industry} · {card.region}</div>
                <div className="text-stone-500">{card.bio}</div>
                {card.email && <div>邮箱：{card.email}</div>}
                {card.phone && <div>电话：{card.phone}</div>}
              </div>
            )}
          </Card>
          <Card>
            <h2 className="mb-2 text-sm font-semibold">我的联系人标签</h2>
            {(tags ?? []).length === 0 ? <EmptyState title="还没有标签" /> : (
              <div className="space-y-2">
                {(tags ?? []).map((tag) => (
                  <div key={tag._id} className="rounded-lg bg-stone-50 px-3 py-2 text-sm">{tag.tag} · {tag.contactName}</div>
                ))}
              </div>
            )}
          </Card>
          {session.permissions["chamber.directory.review"]?.allowed && (
            <Card>
              <h2 className="mb-2 text-sm font-semibold">通讯录审核</h2>
              {(pending ?? []).length === 0 ? <EmptyState title="没有待审资料" /> : (pending ?? []).map((p) => (
                <div key={p._id} className="mb-2 flex items-center justify-between rounded-lg border border-stone-100 px-3 py-2 text-sm">
                  <span>{p.realName} · {p.companyName || "未填公司"}</span>
                  <div className="flex gap-2">
                    <Button size="xs" onClick={() => void review({ memberId: p.memberId, decision: "approve" }).then(() => onNotify("success", "已通过实名"))}>通过</Button>
                    <Button size="xs" variant="outline" onClick={() => void review({ memberId: p.memberId, decision: "reject" }).then(() => onNotify("success", "已驳回"))}>驳回</Button>
                  </div>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
