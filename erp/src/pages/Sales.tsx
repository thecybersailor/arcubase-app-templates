import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { Orders } from "./Purchase.js";

export function Sales() {
  const {
    filters: { q, filter },
  } = useWorkspace();
  const state = useView("sales", useMutation(api.sales.list), {
    q,
    status: (filter as "报价" | "已确认") || undefined,
  });
  return <Orders state={state} />;
}
