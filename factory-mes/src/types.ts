import type { Doc, TableNames } from "../arcubase/_generated/dataModel";
export type { Doc, TableNames };
export type Snapshot = { [T in TableNames]: Doc<T>[] } & {
  me: { id: string; name: string; roles: string[] };
  members: { id: string; name: string; roles: string[] }[];
  unreadCount: number;
  canViewInventory: boolean;
};
export type Props = {
  data: Snapshot;
  run: (
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<{ id?: string; wageAmount?: string }>;
  go: (path: string) => void;
  path: string;
};

export class OperationRejected extends Error {}
