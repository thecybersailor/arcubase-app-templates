import { useEffect, useState } from "react";
import type { ActiveSession } from "./components/AuthGate.js";
import { Workspace } from "./components/Workspace.js";

export type AppProps = {
  authClient: import("@arcubase-packages/auth-service-ts").ServiceClient;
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
    session.partyId,
  ]);
  const [initial, setInitial] = useState(identity);
  useEffect(() => {
    if (initial !== identity) {
      history.replaceState(null, "", "/");
      setInitial(identity);
    }
  }, [identity, initial]);
  if (initial !== identity) return null;
  return <Workspace key={identity} {...props} />;
}
