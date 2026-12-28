import { createContext, useContext } from "react";
import type { ActiveSession } from "../components/AuthGate.js";
import type { useRequest, Message } from "./useRequest.js";
import type { View } from "./useView.js";

export type Page = Exclude<View, "options">;
export type Filters = { q: string; filter: string; kind: string };
export const emptyFilters = { q: "", filter: "", kind: "" };
export const titles = {
  sales: "销售订单",
  purchase: "采购订单",
  operations: "仓库作业",
  stock: "库存结存",
  counts: "库存盘点",
  ledger: "库存流水",
  products: "商品目录",
};
export const WorkspaceContext = createContext<{
  page: Page;
  id?: string;
  creating: boolean;
  session: ActiveSession;
  can: (permission: string) => boolean;
  filters: Filters;
  filter: (patch: Partial<Filters>) => void;
  go: (path: string, note?: Message, replace?: boolean) => void;
  create: () => void;
  close: () => void;
  request: ReturnType<typeof useRequest>;
} | null>(null);
export function useWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw Error("未进入工作区");
  return context;
}
