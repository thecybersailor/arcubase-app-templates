import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Badge, Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card, Textarea } from "../components/blocks.js";
import { Input } from "../components/ui/input.js";
import { errorMessage, formatDateTime } from "../lib/format.js";
import { useI18n } from "../i18n.js";
import { useState } from "react";

export function AdminPage({
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { locale } = useI18n();
  const overview = useQuery(api.admin.overview, {});
  const settings = useQuery(api.admin.getSettingsQuery, {});
  const members = useQuery(api.admin.listMembers, {});
  const logs = useQuery(api.admin.listAuditLogs, { limit: 30 });
  const news = useQuery(api.admin.listNews, { includeDrafts: true });
  const updateSettings = useMutation(api.admin.updateSettings);
  const publishNews = useMutation(api.admin.publishNews);
  const verifyMember = useMutation(api.admin.verifyMember);
  const upsertBanner = useMutation(api.admin.upsertBanner);
  const [newsForm, setNewsForm] = useState({ title: "", summary: "", body: "" });

  if (overview === undefined || settings === undefined) return <Loading variant="rows" />;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-4">
        {[
          ["会员数", overview.members],
          ["已实名", overview.verifiedMembers],
          ["待审供需", overview.pendingListings],
          ["对接成功", overview.completedMatches],
          ["待审求助", overview.pendingHelp],
          ["待审活动", overview.pendingEvents],
          ["待审通讯录", overview.pendingDirectory],
          ["资讯数", overview.newsCount],
        ].map(([label, value]) => (
          <Card key={String(label)} className="p-4">
            <div className="text-xs text-stone-500">{label}</div>
            <div className="text-2xl font-semibold">{value}</div>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">审核策略</h2>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.requireListingReview} onChange={(e) => void updateSettings({ requireListingReview: e.target.checked }).then(() => onNotify("success", "已更新"))} />
            供需默认需审核
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.requireHelpReview} onChange={(e) => void updateSettings({ requireHelpReview: e.target.checked }).then(() => onNotify("success", "已更新"))} />
            求助默认需审核
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={settings.requireDirectoryReview} onChange={(e) => void updateSettings({ requireDirectoryReview: e.target.checked }).then(() => onNotify("success", "已更新"))} />
            通讯录资料需审核
          </label>
          <Button
            variant="outline"
            onClick={() =>
              void upsertBanner({
                title: "会员权益月",
                imageUrl: "https://images.example.com/banner-rights.jpg",
                linkUrl: "/mine",
                sortOrder: 30,
                active: true,
              }).then(() => onNotify("success", "Banner 已添加"))
            }
          >
            添加首页 Banner
          </Button>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">发布资讯</h2>
          <Input placeholder="标题" value={newsForm.title} onChange={(e) => setNewsForm((p) => ({ ...p, title: e.target.value }))} />
          <Input placeholder="摘要" value={newsForm.summary} onChange={(e) => setNewsForm((p) => ({ ...p, summary: e.target.value }))} />
          <Textarea placeholder="正文" value={newsForm.body} onChange={(e) => setNewsForm((p) => ({ ...p, body: e.target.value }))} />
          <Button
            onClick={() =>
              void publishNews({ ...newsForm, publish: true })
                .then(() => {
                  setNewsForm({ title: "", summary: "", body: "" });
                  onNotify("success", "资讯已发布");
                })
                .catch((e) => onNotify("error", errorMessage(e)))
            }
          >
            发布
          </Button>
          <div className="space-y-2">
            {(news ?? []).slice(0, 5).map((item) => (
              <div key={item._id} className="rounded-lg bg-stone-50 px-3 py-2 text-sm">
                <Badge>{item.status === "published" ? "已发布" : item.status === "draft" ? "草稿" : item.status}</Badge> {item.title}
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">会员管理</h2>
          {(members ?? []).length === 0 ? <EmptyState title="暂无会员" /> : (members ?? []).map((m) => (
            <div key={m._id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-stone-100 px-3 py-2 text-sm">
              <div>
                <div className="font-medium">{m.realName}</div>
                <div className="text-xs text-stone-500">{m.companyName || "-"} · {m.verified ? "已实名" : "未实名"} · {m.directoryStatus === "approved" ? "通讯录已通过" : m.directoryStatus === "pending" ? "通讯录待审" : m.directoryStatus === "rejected" ? "通讯录已驳回" : m.directoryStatus}</div>
              </div>
              {!m.verified && (
                <Button size="sm" onClick={() => void verifyMember({ memberId: m.memberId, tier: "会员", duesStatus: "paid" }).then(() => onNotify("success", "已实名通过"))}>通过实名</Button>
              )}
            </div>
          ))}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold">系统日志</h2>
          {(logs ?? []).length === 0 ? <EmptyState title="暂无日志" /> : (logs ?? []).map((log) => (
            <div key={log._id} className="rounded-lg border border-stone-100 px-3 py-2 text-xs">
              <div className="font-medium text-stone-800">{log.detail || log.action}</div>
              <div className="text-stone-500">{({ "listing.review": "供需审核", "directory.review": "通讯录审核", "event.review": "活动审核", "help.review": "求助审核", "listing.match": "供需对接" }[log.action] ?? log.action)} · {formatDateTime(locale, log.createdAt)}</div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
