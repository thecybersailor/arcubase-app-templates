import {
  approve,
  registerHandlers,
  start,
  step,
  type ProcessId,
  type WorkflowState,
} from "@arcubase-packages/workflow";
import { components } from "../_generated/api.js";
import type { Doc, Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { check } from "./core.js";

const roleKey = "manager";
const nodeId = "manager_review";
type PurchaseData = { orderId: Id<"orders"> };
const handlers = registerHandlers<MutationCtx, PurchaseData>()({
  assignees: { manager: async () => [roleKey] },
});
const definition = handlers.defineWorkflow({
  name: "purchase",
  steps: [
    step.approve(nodeId, { assignee: roleKey, actions: ["approve"], next: [] }),
  ],
});

async function activeRole(ctx: MutationCtx) {
  const role = await ctx.runQuery(components.permissions.api.getRoleByKey, {
    key: roleKey,
  });
  return role?.key === roleKey && role.status === "active";
}

export async function isManager(
  ctx: MutationCtx,
  actor: { roles: string[]; permissions: string[] },
) {
  return (
    actor.roles.includes(roleKey) &&
    actor.permissions.includes("purchase.approve") &&
    (await activeRole(ctx))
  );
}

function linkedOrder(ctx: MutationCtx, processId: string) {
  return ctx.db
    .query("orders")
    .withIndex("by_process", (q) => q.eq("processId", processId))
    .unique();
}

export async function submitPurchase(
  ctx: MutationCtx,
  order: Doc<"orders">,
  owner: string,
) {
  check(
    !order.processId && (await activeRole(ctx)),
    "采购审批岗位或流程不可用",
  );
  const state = await start(
    ctx,
    components.purchaseWorkflow,
    definition,
    handlers,
    {
      owner,
      data: { orderId: order._id },
      now: Date.now(),
    },
  );
  if (state.status !== "active" || (await linkedOrder(ctx, state.id))) {
    throw new Error("采购审批流程启动异常");
  }
  return state.id;
}

export async function pendingReview(ctx: MutationCtx, order: Doc<"orders">) {
  if (order.status !== "待审批" || !order.processId) return null;
  const processId = order.processId as ProcessId<"purchaseWorkflow">;
  if ((await linkedOrder(ctx, processId))?._id !== order._id) return null;
  const api = components.purchaseWorkflow.api;
  const inbox = await ctx.runQuery(api.inbox, { assignee: roleKey });
  const tasks = inbox.filter((task) => task.processId === processId);
  const task = tasks[0];
  if (
    tasks.length !== 1 ||
    task.nodeId !== nodeId ||
    task.status !== "pending" ||
    task.assignee !== roleKey
  )
    return null;
  const state = (await ctx.runQuery(api.get, {
    processId,
  })) as WorkflowState<PurchaseData> | null;
  if (
    !state ||
    state.id !== processId ||
    state.name !== definition.name ||
    state.status !== "active" ||
    state.data?.orderId !== order._id ||
    !Array.isArray(state.tasks) ||
    !Array.isArray(state.visits)
  )
    return null;
  const pending = state.tasks.filter((item) => item.status === "pending");
  const current = pending[0];
  if (
    pending.length !== 1 ||
    current.id !== task.taskId ||
    current.nodeId !== nodeId ||
    current.assignee !== roleKey ||
    !state.visits.some(
      (visit) =>
        visit.id === current.visitId &&
        visit.nodeId === nodeId &&
        visit.status === "active",
    )
  )
    return null;
  return { processId, taskId: task.taskId };
}

export async function approvePurchase(
  ctx: MutationCtx,
  order: Doc<"orders">,
  now: number,
) {
  const review = await pendingReview(ctx, order);
  check(review, "采购审批任务已变化，请刷新后重试", "CONFLICT");
  const state = await approve(
    ctx,
    components.purchaseWorkflow,
    review.processId,
    handlers,
    {
      actor: roleKey,
      taskId: review.taskId,
      now,
    },
  );
  if (state.status !== "completed" || state.data.orderId !== order._id) {
    throw new Error("采购审批流程未完成");
  }
}
