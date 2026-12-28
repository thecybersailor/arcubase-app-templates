import { UserMenu } from "./components/UserMenu.js";
import { useI18n, LanguageProvider } from "./i18n";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ServiceProvider } from "@arcubase-packages/auth-react/arcubase";
import { createClients } from "./lib/clients.js";
import { AuthGate } from "./auth.js";
import { Button } from "./components/ui/button.js";
import "./theme.css";
import "./index.css";

function ConnectionFailure() {
  const { t: tr } = useI18n();

  return (
    <main role="alert" className="p-8">
      <UserMenu /> {tr("无法核验会话，请检查网络和浏览器存储。")}{" "}
      <Button onClick={() => location.reload()}>{tr("重新连接")}</Button>
    </main>
  );
}
function InitializationFailure() {
  const { t: tr } = useI18n();

  return (
    <main role="alert" className="p-6">
      <UserMenu />{" "}
      {tr("无法初始化登录，请检查应用配置并允许浏览器使用本地存储。")}{" "}
      <Button onClick={() => location.reload()}>{tr("重试")}</Button>
    </main>
  );
}
function Missing({ keys }: { keys: string[] }) {
  const { t: tr } = useI18n();

  return (
    <main role="alert" className="p-6">
      <UserMenu />{" "}
      {tr("请在 .env 中配置 {keys}。", { keys: keys.join(", ") })}
    </main>
  );
}
function Insecure() {
  const { t: tr } = useI18n();

  return (
    <main role="alert" className="p-6">
      <UserMenu />{" "}
      {tr(
        "请在支持 Web Locks 和 BroadcastChannel 的浏览器中通过安全连接打开生产管理系统。",
      )}
    </main>
  );
}
class ConnectionBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <ConnectionFailure /> : this.props.children;
  }
}

function start() {
  const clients = createClients(import.meta.env);
  if (clients.missing) return <Missing keys={clients.missing} />;
  if (!window.isSecureContext || !navigator.locks || !window.BroadcastChannel)
    return <Insecure />;
  localStorage.setItem("mes.storage.check", "1");
  localStorage.removeItem("mes.storage.check");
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
try {
  root.render(
    <LanguageProvider>
      <ConnectionBoundary>{start()}</ConnectionBoundary>
    </LanguageProvider>,
  );
} catch {
  root.render(
    <LanguageProvider>
      <InitializationFailure />
    </LanguageProvider>,
  );
}
