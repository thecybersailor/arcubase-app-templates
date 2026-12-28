import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ServiceProvider } from "@arcubase-packages/auth-react/arcubase";
import { createClients } from "./lib/clients.js";
import { AuthGate } from "./auth.js";
import { Button } from "./components/ui/button.js";
import "./theme.css";
import "./index.css";

class ConnectionBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main role="alert" className="p-8">
        无法核验会话，请检查网络和浏览器存储。{" "}
        <Button onClick={() => location.reload()}>重新连接</Button>
      </main>
    ) : (
      this.props.children
    );
  }
}

function start() {
  const clients = createClients(import.meta.env);
  if (clients.missing)
    return (
      <p className="p-6" role="alert">
        请在 .env 中配置 {clients.missing.join("、")}。
      </p>
    );
  if (!window.isSecureContext || !navigator.locks || !window.BroadcastChannel)
    return (
      <p role="alert" className="p-6">
        请在支持 Web Locks 和 BroadcastChannel
        的浏览器中通过安全连接打开生产管理系统。
      </p>
    );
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
  root.render(<ConnectionBoundary>{start()}</ConnectionBoundary>);
} catch {
  root.render(
    <p role="alert" className="p-6">
      无法初始化登录，请检查应用配置并允许浏览器使用本地存储。{" "}
      <Button onClick={() => location.reload()}>重试</Button>
    </p>,
  );
}
