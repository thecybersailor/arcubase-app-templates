import { usePendingAction, WorkspaceSkeleton } from "./feedback";
import { UserMenu } from "./components/UserMenu.js";
import { Card } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useI18n, LanguageProvider } from "./i18n";
import { Component, useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ServiceProvider } from "@arcubase-packages/auth-react/arcubase";
import {
  AuthConfig,
  Password,
  Passkey,
  WeChat,
  enUS,
  zhCN,
} from "@arcubase-packages/auth-react";
import {
  createServiceClient,
  type ServiceClient,
} from "@arcubase-packages/auth-service-ts";
import { ArcubaseReactClient, useArcubaseAuth, useQuery } from "arcubase/react";
import { getFunctionName } from "arcubase/server";
import { api } from "../arcubase/_generated/api";
import { McpConnect } from "./components/McpConnect";
import { Workspace } from "./Workspace";
import type { Snapshot } from "./ui";
import "./index.css";

function Message({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <main className="gate">
      <Card className="block">
        <UserMenu />
        <h1>{t("Merchant sign in")}</h1>
        {typeof children === "string" ? t(children) : children}
      </Card>
    </main>
  );
}

function Text({ children }: { children: string }) {
  const { t } = useI18n();
  return <>{t(children)}</>;
}
class Boundary extends Component<{ children: ReactNode; leave?: () => void }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Message>
        <Alert variant="destructive" className="mb-3">
          <AlertDescription>
            <Text>
              Unable to open this store. Check your connection and staff access.
            </Text>
          </AlertDescription>
        </Alert>
        <Button type="button" onClick={() => location.reload()}>
          <Text>Retry</Text>
        </Button>{" "}
        {this.props.leave && (
          <Button type="button" variant="outline" onClick={this.props.leave}>
            <Text>Sign out</Text>
          </Button>
        )}
      </Message>
    );
  }
}

function Live({
  auth,
  client,
  leave,
}: {
  client: ArcubaseReactClient;
  leave: () => void;
  auth: ServiceClient;
}) {
  const { t } = useI18n();
  const data = useQuery(api.admin.snapshot, {});
  if (!data) return <WorkspaceSkeleton label={t("Checking staff access…")} />;
  if (
    location.pathname === "/mcp-connect" &&
    new URLSearchParams(location.search).has("request")
  ) {
    const user = auth.getSession()?.user;
    return (
      <McpConnect
        authClient={auth}
        member={user?.username || user?.email || user?.id || ""}
        shop={data.shops[0]?.name}
        role={data.role}
      />
    );
  }
  return (
    <Workspace
      authClient={auth}
      key={data.role}
      data={data}
      query={client.query.bind(client)}
      run={client.mutation.bind(client)}
      action={client.action.bind(client)}
      leave={leave}
    />
  );
}
function Gate({
  client,
  auth,
}: {
  client: ArcubaseReactClient;
  auth: ServiceClient;
}) {
  const { locale, t } = useI18n();
  const { isLoading, isAuthenticated } = useArcubaseAuth();
  const { busy, begin, finish } = usePendingAction();
  const [error, setError] = useState(false);
  async function leave() {
    if (!begin()) return;
    try {
      await auth.signOut();
    } catch {
      setError(true);
    } finally {
      finish();
    }
  }
  if (busy)
    return (
      <Message>
        <Button disabled aria-busy="true">
          {t("Sign out")}
        </Button>
      </Message>
    );
  if (isLoading) return <WorkspaceSkeleton label={t("Checking session…")} />;
  if (error && isAuthenticated)
    return (
      <Message>
        <Alert variant="destructive" className="mb-3">
          <AlertDescription>
            <Text>Sign out failed.</Text>
          </AlertDescription>
        </Alert>
        <Button
          type="button"
          onClick={() => {
            setError(false);
            void leave();
          }}
        >
          <Text>Retry</Text>
        </Button>
      </Message>
    );
  if (!isAuthenticated) {
    const {
      VITE_AUTH_PASSWORD: password,
      VITE_AUTH_PASSKEY: passkey,
      VITE_AUTH_WECHAT: wechat,
    } = import.meta.env;
    if (![password, passkey, wechat].includes("true"))
      return <Message>Enable a merchant sign-in method.</Message>;
    return (
      <Message>
        <AuthConfig
          authClient={auth}
          localization={locale === "zh-CN" ? zhCN : enUS}
        >
          {wechat === "true" && <WeChat />}
          {passkey === "true" && <Passkey />}
          {password === "true" && <Password />}
        </AuthConfig>
      </Message>
    );
  }
  return (
    <Boundary leave={leave}>
      <Live auth={auth} client={client} leave={leave} />
    </Boundary>
  );
}

async function demo(method: string, args: unknown) {
  const response = await fetch("/__demo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ method, args }, (_, v) =>
      typeof v === "bigint" ? { $bigint: v.toString() } : v,
    ),
  });
  const result = JSON.parse(await response.text(), (_, v) =>
    typeof v?.$bigint === "string" ? BigInt(v.$bigint) : v,
  );
  if (!response.ok || result.error)
    throw Error(result.error || "Demo unavailable");
  return result.value;
}
function Demo() {
  const { t, errorText } = useI18n();
  const [data, setData] = useState<Snapshot>();
  const [error, setError] = useState("");
  async function load() {
    try {
      setData(await demo("admin.snapshot", {}));
      setError("");
    } catch (e) {
      setError(String(e));
    }
  }
  useEffect(() => {
    void load();
  }, []);
  if (error && !data)
    return (
      <Message>
        <Alert variant="destructive" className="mb-3">
          <AlertDescription>{errorText(error)}</AlertDescription>
        </Alert>
        <Button type="button" onClick={() => location.reload()}>
          <Text>Retry</Text>
        </Button>
      </Message>
    );
  if (!data) return <WorkspaceSkeleton label={t("Opening local demo…")} />;
  return (
    <>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{errorText(error)}</AlertDescription>
          <Button onClick={() => location.reload()}>{t("Retry")}</Button>
        </Alert>
      )}
      <Workspace
        data={data}
        query={(ref, args) =>
          demo(getFunctionName(ref).replace(":", "."), args)
        }
        action={async (ref, args) => {
          const result = await demo(
            getFunctionName(ref).replace(":", "."),
            args,
          );
          await load();
          return result;
        }}
        run={async (ref, args) => {
          const result = await demo(
            getFunctionName(ref).replace(":", "."),
            args,
          );
          await load();
          return result;
        }}
      />
    </>
  );
}

function start() {
  const {
    VITE_ARCUBASE_URL: url,
    VITE_AUTH_ISSUER: issuer,
    VITE_AUTH_CLIENT_ID: clientId,
  } = import.meta.env;
  if (
    location.pathname !== "/mcp-connect" &&
    import.meta.env.DEV &&
    !url &&
    !issuer &&
    !clientId
  )
    return <Demo />;
  if (!url || !issuer || !clientId)
    return (
      <Message>
        Set VITE_ARCUBASE_URL, VITE_AUTH_ISSUER and VITE_AUTH_CLIENT_ID.
      </Message>
    );
  if (!window.isSecureContext || !navigator.locks || !window.BroadcastChannel)
    return (
      <Message>
        Use HTTPS with a browser supporting Web Locks and BroadcastChannel.
      </Message>
    );
  const auth = createServiceClient({ issuer, clientId });
  const client = new ArcubaseReactClient(url, { expectAuth: true });
  return (
    <ServiceProvider client={client} authClient={auth}>
      <Gate client={client} auth={auth} />
    </ServiceProvider>
  );
}
const root = createRoot(document.getElementById("root")!);
try {
  root.render(
    <LanguageProvider>
      <Boundary>{start()}</Boundary>
    </LanguageProvider>,
  );
} catch {
  root.render(
    <LanguageProvider>
      <Message>
        Check the authentication configuration and browser storage.
      </Message>
    </LanguageProvider>,
  );
}
