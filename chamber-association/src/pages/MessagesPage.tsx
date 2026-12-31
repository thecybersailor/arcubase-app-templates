import { useState } from "react";
import { useMutation, useQuery } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { ActiveSession } from "../components/AuthGate.js";
import { Loading } from "../components/feedback.js";
import { Button, EmptyState, type ToastText } from "../components/ui.js";
import { Card, Textarea } from "../components/blocks.js";
import { errorMessage, formatDateTime } from "../lib/format.js";
import { useI18n } from "../i18n.js";

export function MessagesPage({
  session,
  onNotify,
}: {
  session: ActiveSession;
  onNotify: (type: "success" | "error", text: ToastText) => void;
}) {
  const { locale } = useI18n();
  const conversations = useQuery(api.messages.listConversations, {});
  const inbox = useQuery(api.messages.inbox, {});
  const [activeId, setActiveId] = useState<string | null>(null);
  const messages = useQuery(
    api.messages.listMessages,
    activeId ? { conversationId: activeId as never } : "skip",
  );
  const send = useMutation(api.messages.send);
  const [draft, setDraft] = useState("");

  if (conversations === undefined || inbox === undefined) return <Loading variant="rows" />;

  const active = conversations.find((c) => c._id === activeId);
  const peerId = active
    ? active.memberAId === session.member._id
      ? active.memberBId
      : active.memberAId
    : null;

  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr_1fr]">
      <Card className="space-y-2">
        <h2 className="text-sm font-semibold">会话</h2>
        {conversations.length === 0 ? (
          <EmptyState title="还没有会话" description="在通讯录里给会员发消息后会出现在这里。" />
        ) : (
          conversations.map((c) => (
            <button
              key={c._id}
              type="button"
              className={"block w-full rounded-xl border px-3 py-2 text-left " + (activeId === c._id ? "border-primary bg-primary/5" : "border-stone-100")}
              onClick={() => setActiveId(c._id)}
            >
              <div className="truncate text-sm">{c.lastPreview}</div>
              <div className="mt-1 text-xs text-stone-500">{formatDateTime(locale, c.lastMessageAt)}</div>
            </button>
          ))
        )}
      </Card>
      <Card className="flex min-h-[28rem] flex-col">
        <h2 className="mb-3 text-sm font-semibold">聊天</h2>
        {!activeId ? (
          <EmptyState title="选择一个会话" />
        ) : messages === undefined ? (
          <Loading variant="rows" />
        ) : (
          <>
            <div className="flex-1 space-y-2 overflow-y-auto">
              {messages.map((m) => (
                <div
                  key={m._id}
                  className={"max-w-[85%] rounded-2xl px-3 py-2 text-sm " + (m.senderMemberId === session.member._id ? "ml-auto bg-primary text-primary-foreground" : "bg-stone-100 text-stone-800")}
                >
                  {m.body}
                  <div className={"mt-1 text-[10px] " + (m.senderMemberId === session.member._id ? "text-primary-foreground/70" : "text-stone-500")}>
                    {formatDateTime(locale, m.createdAt)}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 space-y-2">
              <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="输入消息" />
              <Button
                disabled={!draft.trim() || !peerId}
                onClick={() =>
                  void send({ toMemberId: peerId!, body: draft.trim() })
                    .then(() => {
                      setDraft("");
                      onNotify("success", "已发送");
                    })
                    .catch((e) => onNotify("error", errorMessage(e)))
                }
              >
                发送
              </Button>
            </div>
          </>
        )}
      </Card>
      <Card className="space-y-2">
        <h2 className="text-sm font-semibold">通知（未读 {inbox.unreadCount}）</h2>
        {inbox.messages.length === 0 ? (
          <EmptyState title="暂无通知" />
        ) : (
          inbox.messages.map((m: any) => (
            <div key={String(m.messageId)} className="rounded-xl border border-stone-100 px-3 py-2 text-sm">
              <div className="font-medium">{m.title}</div>
              <div className="text-xs text-stone-500">{formatDateTime(locale, m.createdAt)}</div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
