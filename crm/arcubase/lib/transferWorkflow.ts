import {
  registerHandlers,
  step,
} from "@arcubase-packages/workflow";
import { businessError } from "arcubase/server";
import type { Id } from "../_generated/dataModel.js";
import type { MutationCtx } from "../_generated/server.js";
import { assertActiveMember, type MemberId } from "./authz.js";
import { components } from "../_generated/api.js";
import { appendNote } from "./helpers.js";

export interface TransferWorkflowData {
  targetType: "lead" | "customer";
  targetId: string;
  targetName: string;
  fromMemberId: string;
  fromMemberName: string;
  toMemberId: string;
  toMemberName: string;
  requesterMemberId: MemberId;
  requesterName: string;
  reason: string;
  cascadeOpenLeads: boolean;
}

export const crmTransferHandlers = registerHandlers<MutationCtx, TransferWorkflowData>()({
  assignees: {
    directManager: async ({ ctx, owner }) => {
      const managerId = await ctx.runQuery(components.organization.api.getManager, {
        memberId: owner as MemberId,
      });
      if (!managerId) {
        throw businessError("发起人缺少在职直属主管，无法发起转移审批");
      }
      const manager = await ctx.runQuery(components.organization.api.getMember, { memberId: managerId });
      if (!manager || manager.status !== "active") {
        throw businessError("发起人缺少在职直属主管，无法发起转移审批");
      }
      return [manager._id];
    },
  },
  runs: {
    executeTransfer: async ({ ctx, data, id: processId }) => {
      const toMember = await assertActiveMember(ctx, data.toMemberId, "目标负责人");
      const requester = await ctx.runQuery(components.organization.api.getMember, {
        memberId: data.requesterMemberId,
      });
      const author = requester ?? toMember;
      const now = Date.now();

      if (data.targetType === "lead") {
        const leadId = data.targetId as Id<"leads">;
        const lead = await ctx.db.get("leads", leadId);
        if (!lead) throw businessError("目标销售记录不存在，审批已中止");
        if (lead.ownerMemberId !== data.fromMemberId) {
          throw businessError("当前负责人已变更，审批生效失败，事务已回滚");
        }
        if (lead.pendingTransferProcessId !== processId) {
          throw businessError("转移审批状态不匹配，事务已回滚");
        }
        await ctx.db.patch("leads", leadId, {
          ownerMemberId: data.toMemberId,
          pendingTransferProcessId: undefined,
          updatedAt: now,
        });
        await appendNote(ctx, {
          targetType: "lead",
          targetId: leadId,
          kind: "system",
          body: `转移审批通过：负责人由 ${data.fromMemberName} 变更为 ${toMember.name}（原因：${data.reason}）`,
          author,
        });
      } else {
        const customerId = data.targetId as Id<"customers">;
        const customer = await ctx.db.get("customers", customerId);
        if (!customer) throw businessError("目标客户不存在，审批已中止");
        if (customer.ownerMemberId !== data.fromMemberId) {
          throw businessError("客户当前负责人已变更，审批生效失败，事务已回滚");
        }
        if (customer.pendingTransferProcessId !== processId) {
          throw businessError("转移审批状态不匹配，事务已回滚");
        }
        await ctx.db.patch("customers", customerId, {
          ownerMemberId: data.toMemberId,
          pendingTransferProcessId: undefined,
          updatedAt: now,
        });
        let cascaded = 0;
        if (data.cascadeOpenLeads) {
          const linked = await ctx.db
            .query("leads")
            .withIndex("by_customer", (q) => q.eq("customerId", customerId))
            .collect();
          for (const lead of linked) {
            if (
              lead.status === "open" &&
              lead.ownerMemberId === data.fromMemberId &&
              !lead.pendingTransferProcessId
            ) {
              await ctx.db.patch("leads", lead._id, {
                ownerMemberId: data.toMemberId,
                updatedAt: now,
              });
              await appendNote(ctx, {
                targetType: "lead",
                targetId: lead._id,
                kind: "system",
                body: `随客户转移审批通过：负责人由 ${data.fromMemberName} 变更为 ${toMember.name}`,
                author,
              });
              cascaded++;
            }
          }
        }
        await appendNote(ctx, {
          targetType: "customer",
          targetId: customerId,
          kind: "system",
          body: `转移审批通过：客户负责人由 ${data.fromMemberName} 变更为 ${toMember.name}${cascaded > 0 ? `（连带转移 ${cascaded} 条未关闭的线索或商机）` : ""}（原因：${data.reason}）`,
          author,
        });
      }
    },
  },
});

export const crmTransferDef = crmTransferHandlers.defineWorkflow({
  name: "crm_transfer",
  retract: "start",
  steps: [
    step.approve("manager_review", {
      assignee: "directManager",
      actions: ["approve", "reject"],
      commentRequired: ["reject"],
      next: ["apply_transfer"],
    }),
    step.run("apply_transfer", "executeTransfer"),
  ],
});
