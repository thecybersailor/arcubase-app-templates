import { UserMenu } from "./components/UserMenu.js";
import React from "react";
import ReactDOM from "react-dom/client";
import { ServiceProvider } from "@arcubase-packages/auth-react/arcubase";
import { App } from "./App.js";
import { createClients } from "./lib/clients.js";
import { LanguageProvider, useI18n } from "./i18n.js";
import "./index.css";

const clients = createClients(import.meta.env);

function Root() {
  const { locale, t } = useI18n();
  if (clients.missing) {
    return (
      <div className="p-6">
        <UserMenu />
        <p role="alert">
          {t("请在 .env 中配置 {variables}。", {
            variables: clients.missing.join(locale === "zh-CN" ? "、" : ", "),
          })}
        </p>
      </div>
    );
  }
  return (
    <ServiceProvider client={clients.arcubaseClient} authClient={clients.authClient}>
      <App clients={clients} />
    </ServiceProvider>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <LanguageProvider>
      <Root />
    </LanguageProvider>
  </React.StrictMode>,
);
