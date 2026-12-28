import { type CSSProperties, useState, useEffect } from "react";
import type { ActiveSession } from "./components/AuthGate.js";
import { SidebarProvider } from "./components/ui/sidebar.js";
import { Workspace } from "./components/Workspace.js";

export type AppProps = {
  session: ActiveSession;
  onSignOut: () => Promise<void>;
};

export default function App(props: AppProps) {
  const { session } = props;
  const identity = JSON.stringify([
    session.member._id,
    session.company,
    session.roles,
    session.permissions,
    session.home,
  ]);
  const [initial, setInitial] = useState(identity);
  useEffect(() => {
    if (initial !== identity) {
      history.replaceState(null, "", "/");
      setInitial(identity);
    }
  }, [identity, initial]);
  if (initial !== identity) return null;
  return (
    <SidebarProvider style={{ "--sidebar-width": "224px" } as CSSProperties}>
      <Workspace key={identity} {...props} />
    </SidebarProvider>
  );
}
