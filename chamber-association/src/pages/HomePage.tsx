import { useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { Loading } from "../components/feedback.js";
import { Badge, EmptyState } from "../components/ui.js";
import { Card } from "../components/blocks.js";
import { formatDateTime, LISTING_KIND_LABELS } from "../lib/format.js";
import { useI18n } from "../i18n.js";
import { CalendarDays, Handshake, LifeBuoy, Newspaper } from "lucide-react";
import type { ToastText } from "../components/ui.js";

export function HomePage({
  onNavigate,
}: {
  onNavigate: (href: string) => void;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { locale } = useI18n();
  const data = useQuery(api.home.workspace, {});
  if (data === undefined) return <Loading variant="rows" />;

  return (
    <div className="space-y-5">
      <section className="grid gap-3 md:grid-cols-4">
        {[
          { label: "已发布供需", value: data.hotListings.length, href: "listings", icon: Handshake },
          { label: "即将开始的活动", value: data.upcomingEvents.length, href: "events", icon: CalendarDays },
          { label: "紧急求助", value: data.urgentHelp.length, href: "help", icon: LifeBuoy },
          { label: "协会资讯", value: data.news.length, href: "home", icon: Newspaper },
        ].map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => onNavigate(item.href)}
            className="rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-sm transition hover:border-stone-300"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs text-stone-500">{item.label}</span>
              <item.icon className="h-4 w-4 text-stone-400" />
            </div>
            <div className="mt-2 text-2xl font-semibold text-stone-900">{item.value}</div>
          </button>
        ))}
      </section>

      {data.banners.length > 0 && (
        <section className="grid gap-3 md:grid-cols-2">
          {data.banners.map((banner) => (
            <Card key={banner._id} className="overflow-hidden p-0">
              <div className="bg-gradient-to-r from-stone-800 to-stone-600 px-5 py-8 text-white">
                <div className="text-xs uppercase tracking-wide text-stone-300">会员活动</div>
                <h3 className="mt-2 text-lg font-semibold">{banner.title}</h3>
              </div>
            </Card>
          ))}
        </section>
      )}

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">热门供需</h2>
            <button type="button" className="text-xs text-primary" onClick={() => onNavigate("listings")}>
              查看全部
            </button>
          </div>
          {data.hotListings.length === 0 ? (
            <EmptyState title="暂无供需" description="发布第一条供需信息，开启会员对接。" />
          ) : (
            <div className="space-y-3">
              {data.hotListings.map((item) => (
                <div key={item._id} className="rounded-xl border border-stone-100 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge>{LISTING_KIND_LABELS[item.kind] ?? item.kind}</Badge>
                    {item.urgent && <Badge className="border-rose-200 bg-rose-50 text-rose-700">紧急</Badge>}
                    {item.pinned && <Badge className="border-amber-200 bg-amber-50 text-amber-700">置顶</Badge>}
                  </div>
                  <div className="mt-2 text-sm font-medium text-stone-900">{item.title}</div>
                  <div className="mt-1 text-xs text-stone-500">
                    {item.companyNameSnapshot ?? item.ownerNameSnapshot} · {formatDateTime(locale, item.updatedAt)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">近期活动</h2>
            <button type="button" className="text-xs text-primary" onClick={() => onNavigate("events")}>
              活动日历
            </button>
          </div>
          {data.upcomingEvents.length === 0 ? (
            <EmptyState title="暂无活动" description="会务或会员发起活动后将显示在这里。" />
          ) : (
            <div className="space-y-3">
              {data.upcomingEvents.map((event) => (
                <div key={event._id} className="rounded-xl border border-stone-100 p-3">
                  <div className="text-sm font-medium text-stone-900">{event.title}</div>
                  <div className="mt-1 text-xs text-stone-500">
                    {formatDateTime(locale, event.startsAt)}
                    {event.location ? " · " + event.location : ""}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {event.tags.map((tag) => (
                      <Badge key={tag}>{tag}</Badge>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
