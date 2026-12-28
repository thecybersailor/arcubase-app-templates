import React from "react";
import ReactDOM from "react-dom/client";
import { ServiceProvider } from "@arcubase-packages/auth-react/arcubase";
import { App } from "./App.js";
import { createClients } from "./lib/clients.js";
import "./index.css";

const clients = createClients(import.meta.env);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {clients.missing ? (
      <p role="alert" className="p-6">请在 .env 中配置 {clients.missing.join("、")}。</p>
    ) : (
      <ServiceProvider client={clients.arcubaseClient} authClient={clients.authClient}>
        <App clients={clients} />
      </ServiceProvider>
    )}
  </React.StrictMode>,
);
