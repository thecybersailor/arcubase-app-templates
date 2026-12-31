import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Badge, Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card, Textarea } from "../components/blocks.js";
import { Input } from "../components/ui/input.js";
import { NativeSelect } from "../components/ui/native-select.js";
import { errorMessage, STATUS_META } from "../lib/format.js";

export function HelpPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const [tab, setTab] = useState<"market" | "review">("market");
  const [category, setCategory] = useState("");
  const published = useQuery(api.help.listPublished, { category: category || undefined });
  const pending = useQuery(
    api.help.listPendingReview,
    tab === "review" && session.permissions["chamber.help.review"]?.allowed ? {} : "skip",
  );
  const createHelp = useMutation(api.help.create);
  const reviewHelp = useMutation(api.help.review);
  const respond = useMutation(api.help.respond);
  const [form, setForm] = useState({
    category: "融资对接",
    title: "",
    description: "",
    anonymous: false,
    urgent: false,
  });

  const canReview = Boolean(session.permissions["chamber.help.review"]?.allowed);
  const rows = tab === "market" ? published : pending;

  if (published === undefined) return <Loading variant="rows" />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button variant={tab === "market" ? "default" : "outline"} onClick={() => setTab("market")}>求助广场</Button>
        {canReview && (
          <Button variant={tab === "review" ? "default" : "outline"} onClick={() => setTab("review")}>待审核</Button>
        )}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <div className="space-y-3">
          {tab === "market" && (
            <Card>
              <NativeSelect value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">全部分类</option>
                <option value="融资对接">融资对接</option>
                <option value="法律咨询">法律咨询</option>
                <option value="人才招聘">人才招聘</option>
                <option value="其他">其他</option>
              </NativeSelect>
            </Card>
          )}
          {rows === undefined ? (
            <Loading variant="rows" />
          ) : rows.length === 0 ? (
            <EmptyState title="暂无求助" description="会员发起求助后，其他会员可以响应。" />
          ) : (
            rows.map((item) => {
              const status = STATUS_META[item.status] ?? STATUS_META.draft;
              return (
                <Card key={item._id} className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    <Badge>{item.category}</Badge>
                    <Badge className={status.cls}>{status.label}</Badge>
                    {item.urgent && <Badge className="border-rose-200 bg-rose-50 text-rose-700">紧急</Badge>}
                    {item.anonymous && <Badge>匿名</Badge>}
                  </div>
                  <div>
                    <h3 className="font-semibold text-stone-900">{item.title}</h3>
                    <p className="mt-1 text-sm text-stone-600 whitespace-pre-wrap">{item.description}</p>
                    <p className="mt-2 text-xs text-stone-500">发起人：{item.ownerNameSnapshot}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {tab === "market" && (
                      <Button
                        size="sm"
                        onClick={() =>
                          void respond({ helpRequestId: item._id, body: "我可以提供帮助，请私信联系。" })
                            .then(() => onNotify("success", "已响应求助"))
                            .catch((err) => onNotify("error", errorMessage(err)))
                        }
                      >
                        我来帮
                      </Button>
                    )}
                    {tab === "review" && (
                      <>
                        <Button size="sm" onClick={() => void reviewHelp({ helpRequestId: item._id, decision: "approve" }).then(() => onNotify("success", "已通过")).catch((e) => onNotify("error", errorMessage(e)))}>通过</Button>
                        <Button size="sm" variant="outline" onClick={() => void reviewHelp({ helpRequestId: item._id, decision: "reject", rejectReason: "请补充细节" }).then(() => onNotify("success", "已驳回")).catch((e) => onNotify("error", errorMessage(e)))}>驳回</Button>
                      </>
                    )}
                  </div>
                </Card>
              );
            })
          )}
        </div>
        <Card className="h-fit space-y-3">
          <h2 className="text-sm font-semibold">发起求助</h2>
          <NativeSelect value={form.category} onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}>
            <option value="融资对接">融资对接</option>
            <option value="法律咨询">法律咨询</option>
            <option value="人才招聘">人才招聘</option>
            <option value="其他">其他</option>
          </NativeSelect>
          <Input placeholder="标题" value={form.title} onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))} />
          <Textarea placeholder="详细说明" value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.anonymous} onChange={(e) => setForm((p) => ({ ...p, anonymous: e.target.checked }))} />匿名发布</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.urgent} onChange={(e) => setForm((p) => ({ ...p, urgent: e.target.checked }))} />紧急求助</label>
          <Button
            disabled={!form.title.trim() || !form.description.trim()}
            onClick={() =>
              void createHelp(form)
                .then(() => {
                  onNotify("success", "求助已提交");
                  setForm({ category: "融资对接", title: "", description: "", anonymous: false, urgent: false });
                })
                .catch((err) => onNotify("error", errorMessage(err)))
            }
          >
            提交求助
          </Button>
        </Card>
      </div>
    </div>
  );
}
