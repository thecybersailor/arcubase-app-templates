import { UserMenu } from "./components/UserMenu.js";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ServiceProvider } from "@arcubase-packages/auth-react/arcubase";
import { createClients } from "./lib/clients.js";
import { AuthGate } from "./components/AuthGate.js";
import { Button } from "./components/ui/button.js";
import { LanguageProvider, useI18n } from "./i18n.js";
import "./index.css";

function StartupError({
  message,
  missing,
  retry,
}: {
  message: string;
  missing?: string[];
  retry?: string;
}) {
  const { t } = useI18n();
  return (
    <main className="p-6 space-y-3">
      <UserMenu />
      <p role="alert">{t(message, { items: missing?.join(t("、")) ?? "" })}</p>
      {retry && <Button onClick={() => location.reload()}>{t(retry)}</Button>}
    </main>
  );
}

class ConnectionBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <StartupError
        message="无法核验会话，请检查网络和浏览器存储。"
        retry="重新连接"
      />
    ) : (
      this.props.children
    );
  }
}

function start() {
  const clients = createClients(import.meta.env);
  if (clients.missing) {
    return (
      <StartupError
        message="请在 .env 中配置 {items}。"
        missing={clients.missing}
      />
    );
  }
  if (!window.isSecureContext || !navigator.locks || !window.BroadcastChannel) {
    return (
      <StartupError message="请在支持 Web Locks 和 BroadcastChannel 的浏览器中通过安全连接打开渠道订货系统。" />
    );
  }
  localStorage.setItem("channel-ordering.storage.check", "1");
  localStorage.removeItem("channel-ordering.storage.check");
  return (
    <ServiceProvider
      client={clients.arcubaseClient}
      authClient={clients.authClient}
    >
      <AuthGate clients={clients} />
    </ServiceProvider>
  );
}

const root = createRoot(document.getElementById("root")!);
let content: ReactNode;
try {
  content = start();
} catch {
  content = (
    <StartupError
      message="无法初始化登录，请检查应用配置并允许浏览器使用本地存储。"
      retry="重试"
    />
  );
}
root.render(
  <LanguageProvider>
    <ConnectionBoundary>{content}</ConnectionBoundary>
  </LanguageProvider>,
);
