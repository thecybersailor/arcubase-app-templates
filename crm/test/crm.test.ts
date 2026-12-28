import assert from "node:assert/strict";
import test from "node:test";
import * as activities from "../arcubase/activities.js";
import * as customers from "../arcubase/customers.js";
import * as demo from "../arcubase/demo.js";
import * as leads from "../arcubase/leads.js";
import { crmTransferHandlers } from "../arcubase/lib/transferWorkflow.js";
import { components } from "../arcubase/_generated/api.js";
import { NOT_FOUND_OR_FORBIDDEN } from "../arcubase/lib/constants.js";
import * as notes from "../arcubase/notes.js";
import * as pool from "../arcubase/pool.js";
import * as reports from "../arcubase/reports.js";
import * as session from "../arcubase/session.js";
import * as settings from "../arcubase/settings.js";
import * as transfers from "../arcubase/transfers.js";
import type { Id } from "../arcubase/_generated/dataModel.js";
import { createTestEnv } from "./harness.js";

const ID_ADMIN = { tokenIdentifier: "demo|zhouming", name: "周明", email: "zhouming@example.com" };
const ID_MANAGER = { tokenIdentifier: "demo|chenmin", name: "陈敏", email: "chenmin@example.com" };
const ID_SALES_A = { tokenIdentifier: "demo|xiaolin", name: "小林", email: "xiaolin@example.com" };
const ID_SALES_B = { tokenIdentifier: "demo|aqiang", name: "阿强", email: "aqiang@example.com" };
const ID_UNLINKED = { tokenIdentifier: "demo|stranger", name: "外部访客", email: "stranger@example.com" };

test("Auth: unauthenticated, bootstrapAdmin on empty DB, unlinked & departed enforcement", async () => {
  const env = createTestEnv();

  // 1. Unauthenticated
  const anon = await env.call(session.me, env.ctxAs(null), {});
  assert.equal(anon.status, "unauthenticated");
  await assert.rejects(() => env.call(leads.list, env.ctxAs(null), {}), /请先登录/);

  // 2. Empty DB allows first signed-in user to bootstrapAdmin
  const first = await env.call(session.me, env.ctxAs(ID_UNLINKED), {});
  assert.equal(first.status, "unlinked");
  if (first.status === "unlinked") {
    assert.equal(first.canBootstrap, true);
  }
  const boot = await env.call(session.bootstrapAdmin, env.ctxAs(ID_UNLINKED), {
    name: "首位管理员",
    departmentName: "总部",
  });
  assert.ok(boot.memberId);

  // Second bootstrap must fail
  await assert.rejects(
    () => env.call(session.bootstrapAdmin, env.ctxAs(ID_ADMIN), {}),
    /组织已初始化/,
  );

  // Unlinked user after initialization cannot access CRM
  const unlinkedAfter = await env.call(session.me, env.ctxAs(ID_ADMIN), {});
  assert.equal(unlinkedAfter.status, "unlinked");
  if (unlinkedAfter.status === "unlinked") {
    assert.equal(unlinkedAfter.canBootstrap, false);
  }
  await assert.rejects(() => env.call(leads.list, env.ctxAs(ID_ADMIN), {}), /尚未绑定组织成员/);

  // Departed member is rejected
  await env.ctxAs(ID_UNLINKED).runMutation(components.organization.api.departMember, { memberId: boot.memberId });
  const departed = await env.call(session.me, env.ctxAs(ID_UNLINKED), {});
  assert.equal(departed.status, "departed");
  await assert.rejects(() => env.call(leads.list, env.ctxAs(ID_UNLINKED), {}), /已离职/);
});

test("Data scope isolation & anti-enumeration across Sales / Manager / Admin", async () => {
  const env = createTestEnv();

  for (const identity of [null, ID_ADMIN, { tokenIdentifier: "admin" }]) {
    await assert.rejects(() => env.call(demo.seed, env.ctxAs(identity), {}), {
      name: "BusinessError", message: "Use the local development runner.",
    });
  }
  const seeded = await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  assert.equal(seeded.seeded, true);
  // Idempotent second call
  const seededAgain = await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  assert.equal(seededAgain.seeded, false);

  const salesALeads = await env.call(leads.list, env.ctxAs(ID_SALES_A), {});
  const salesBLeads = await env.call(leads.list, env.ctxAs(ID_SALES_B), {});
  const mgrLeads = await env.call(leads.list, env.ctxAs(ID_MANAGER), {});
  const adminLeads = await env.call(leads.list, env.ctxAs(ID_ADMIN), {});

  // SalesA sees only own records (2: opp1 + lead); SalesB sees only own (1: opp2)
  assert.equal(salesALeads.length, 2);
  assert.equal(salesBLeads.length, 1);
  // Manager (East dept_tree) sees East dept (SalesA's 2) and NOT North dept (SalesB's 1)
  assert.equal(mgrLeads.length, 2);
  // Admin (all) sees all 3 assigned records
  assert.equal(adminLeads.length, 3);

  // Anti-enumeration: SalesA requesting SalesB's lead ID or a nonexistent ID gets identical error
  const salesBOppId = salesBLeads[0]._id;
  await assert.rejects(
    () => env.call(leads.get, env.ctxAs(ID_SALES_A), { leadId: salesBOppId }),
    new RegExp(NOT_FOUND_OR_FORBIDDEN),
  );
  await assert.rejects(
    () => env.call(leads.get, env.ctxAs(ID_SALES_A), { leadId: "leads_999999" as Id<"leads"> }),
    new RegExp(NOT_FOUND_OR_FORBIDDEN),
  );

  // Reports also strictly scoped
  const salesAReport = await env.call(reports.summary, env.ctxAs(ID_SALES_A), {});
  const adminReport = await env.call(reports.summary, env.ctxAs(ID_ADMIN), {});
  assert.equal(salesAReport.kpi.openOppCount, 1);
  assert.equal(adminReport.kpi.openOppCount, 2);
});

test("Leads lifecycle: convert, stage conflict, auto-won, markLost validation, restore", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});

  const { leadId } = await env.call(leads.create, env.ctxAs(ID_SALES_A), {
    type: "lead",
    name: "测试新线索",
    companyName: "新锐科技",
    contactName: "王经理",
    expectedAmount: 180000,
    tags: ["重点"],
  });

  // Convert lead -> opportunity + create customer
  const conv = await env.call(leads.convert, env.ctxAs(ID_SALES_A), {
    leadId,
    customerMode: "create",
  });
  assert.ok(conv.customerId);
  assert.ok(conv.stageId);

  // Double convert must fail
  await assert.rejects(
    () => env.call(leads.convert, env.ctxAs(ID_SALES_A), { leadId, customerMode: "none" }),
    /已转化或已关闭/,
  );

  // Stage move with stale expectedStageId must fail
  const cfg = await env.call(settings.get, env.ctxAs(ID_SALES_A), {});
  const stage2 = cfg.stages[1]._id;
  const stage3 = cfg.stages[2]._id;
  const wonStage = cfg.stages.find((s) => s.isWon)!._id;

  await assert.rejects(
    () =>
      env.call(leads.moveStage, env.ctxAs(ID_SALES_A), {
        leadId,
        expectedStageId: stage3,
        toStageId: stage2,
      }),
    /阶段已被更新/,
  );

  // Valid move to stage2
  await env.call(leads.moveStage, env.ctxAs(ID_SALES_A), {
    leadId,
    expectedStageId: conv.stageId,
    toStageId: stage2,
  });

  // Move to isWon stage auto-marks won
  const wonRes = await env.call(leads.moveStage, env.ctxAs(ID_SALES_A), {
    leadId,
    expectedStageId: stage2,
    toStageId: wonStage,
  });
  assert.equal(wonRes.status, "won");

  // Restore back to open
  const restored = await env.call(leads.restore, env.ctxAs(ID_SALES_A), { leadId });
  assert.equal(restored.status, "open");

  // Disabled lost reason is rejected
  const reasonId = cfg.lostReasons[0]._id;
  await env.call(settings.toggleLostReason, env.ctxAs(ID_ADMIN), {
    lostReasonId: reasonId,
    active: false,
  });
  await assert.rejects(
    () => env.call(leads.markLost, env.ctxAs(ID_SALES_A), { leadId, lostReasonId: reasonId }),
    /启用丢单原因/,
  );

  // Active lost reason succeeds
  const activeReason = cfg.lostReasons[1]._id;
  const lostRes = await env.call(leads.markLost, env.ctxAs(ID_SALES_A), {
    leadId,
    lostReasonId: activeReason,
    feedback: "客户预算冻结",
  });
  assert.equal(lostRes.status, "lost");
});

test("Public pool concurrency: double-claim rejected, manager assign scoped", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});

  const poolItems = await env.call(pool.list, env.ctxAs(ID_SALES_A), {});
  assert.equal(poolItems.length, 1);
  const poolLeadId = poolItems[0]._id;

  // First claim succeeds
  await env.call(pool.claim, env.ctxAs(ID_SALES_A), { leadId: poolLeadId });

  // Second claim fails with conflict
  await assert.rejects(
    () => env.call(pool.claim, env.ctxAs(ID_SALES_B), { leadId: poolLeadId }),
    /已被他人领取或分配/,
  );

  // Create another pool record; manager can assign to East member (SalesA), NOT North member (SalesB)
  const { leadId: pool2 } = await env.call(leads.create, env.ctxAs(ID_ADMIN), {
    type: "lead",
    name: "公海测试2",
    expectedAmount: 50000,
    ownerMemberId: null,
  });
  const meSalesA = await env.call(session.me, env.ctxAs(ID_SALES_A), {});
  const meSalesB = await env.call(session.me, env.ctxAs(ID_SALES_B), {});
  assert.equal(meSalesA.status, "active");
  assert.equal(meSalesB.status, "active");
  if (meSalesA.status !== "active" || meSalesB.status !== "active") return;

  const candidates = await env.call(settings.listOrgPicker, env.ctxAs(ID_MANAGER), {
    forPoolAssignment: true,
  });
  assert.ok(candidates.some((member) => member.memberId === meSalesA.member._id));
  assert.ok(!candidates.some((member) => member.memberId === meSalesB.member._id));
  await assert.rejects(
    () => env.call(settings.listOrgPicker, env.ctxAs(ID_SALES_A), { forPoolAssignment: true }),
    { name: "BusinessError" },
  );

  await assert.rejects(
    () =>
      env.call(pool.assign, env.ctxAs(ID_MANAGER), {
        leadId: pool2,
        toMemberId: meSalesB.member._id,
      }),
    new RegExp(NOT_FOUND_OR_FORBIDDEN),
  );
  await env.call(pool.assign, env.ctxAs(ID_MANAGER), {
    leadId: pool2,
    toMemberId: meSalesA.member._id,
  });
});

test("Transfer approval workflow end-to-end: request, concurrent block, reject, retract, approve & preserve history", async (t) => {
  const assign = t.mock.method(crmTransferHandlers.assignees, "directManager");
  const execute = t.mock.method(crmTransferHandlers.runs, "executeTransfer");
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});

  const meSalesA = await env.call(session.me, env.ctxAs(ID_SALES_A), {});
  const meSalesB = await env.call(session.me, env.ctxAs(ID_SALES_B), {});
  if (meSalesA.status !== "active" || meSalesB.status !== "active") throw new Error("Expected active");

  const salesALeads = await env.call(leads.list, env.ctxAs(ID_SALES_A), { type: "opportunity" });
  const oppId = salesALeads[0]._id;

  // Add a note as SalesA before transfer
  await env.call(notes.add, env.ctxAs(ID_SALES_A), {
    targetType: "lead",
    targetId: oppId,
    body: "转移前的关键跟进记录",
  });

  // 1. SalesA submits transfer request -> routed to Manager (陈敏) via organization.getManager
  const req1 = await env.call(transfers.request, env.ctxAs(ID_SALES_A), {
    targetType: "lead",
    targetId: oppId,
    fromMemberId: meSalesA.member._id,
    toMemberId: meSalesB.member._id,
    reason: "华北分公司接手项目",
  });
  assert.equal(req1.status, "active");

  // Concurrent second request blocked by pendingTransferProcessId
  await assert.rejects(
    () =>
      env.call(transfers.request, env.ctxAs(ID_SALES_A), {
        targetType: "lead",
        targetId: oppId,
        fromMemberId: meSalesA.member._id,
        toMemberId: meSalesB.member._id,
        reason: "重复申请",
      }),
    /审批中的转移申请/,
  );

  // Manager sees task in inbox; rejecting without comment fails
  const mgrInbox1 = await env.call(transfers.listInbox, env.ctxAs(ID_MANAGER), {});
  assert.equal(mgrInbox1.pendingForMe.length, 1);
  const task1 = mgrInbox1.pendingForMe[0];

  await assert.rejects(
    () =>
      env.call(transfers.decide, env.ctxAs(ID_MANAGER), {
        processId: task1.processId,
        taskId: task1.taskId,
        decision: "reject",
      }),
    /必须填写审批意见/,
  );

  // Manager rejects with comment -> pendingTransferProcessId cleared, owner unchanged
  await env.call(transfers.decide, env.ctxAs(ID_MANAGER), {
    processId: task1.processId,
    taskId: task1.taskId,
    decision: "reject",
    comment: "请先补充报价单",
  });
  const afterReject = await env.call(leads.get, env.ctxAs(ID_SALES_A), { leadId: oppId });
  assert.equal(afterReject.ownerMemberId, meSalesA.member._id);
  assert.equal(afterReject.pendingTransferProcessId, undefined);

  // 2. SalesA resubmits and retracts
  const req2 = await env.call(transfers.request, env.ctxAs(ID_SALES_A), {
    targetType: "lead",
    targetId: oppId,
    fromMemberId: meSalesA.member._id,
    toMemberId: meSalesB.member._id,
    reason: "重新提交",
  });
  await env.call(transfers.retract, env.ctxAs(ID_SALES_A), { processId: req2.processId });
  const afterRetract = await env.call(leads.get, env.ctxAs(ID_SALES_A), { leadId: oppId });
  assert.equal(afterRetract.pendingTransferProcessId, undefined);

  // 3. SalesA submits again and Manager approves -> owner atomically changes to SalesB & history preserved
  await env.call(transfers.request, env.ctxAs(ID_SALES_A), {
    targetType: "lead",
    targetId: oppId,
    fromMemberId: meSalesA.member._id,
    toMemberId: meSalesB.member._id,
    reason: "报价单已补充，正式交接",
  });
  const mgrInbox2 = await env.call(transfers.listInbox, env.ctxAs(ID_MANAGER), {});
  assert.equal(mgrInbox2.pendingForMe.length, 1);
  const task2 = mgrInbox2.pendingForMe[0];

  // A failed root mutation rolls back both the approval and the CRM ownership update.
  await assert.rejects(
    () => env.call(async (ctx) => {
      await transfers.decide._handler(ctx, {
        processId: task2.processId,
        taskId: task2.taskId,
        decision: "approve",
      });
      throw new Error("Abort after approval");
    }, env.ctxAs(ID_MANAGER), {}),
    /Abort after approval/,
  );
  const retry = await env.call(transfers.listInbox, env.ctxAs(ID_MANAGER), {});
  assert.deepEqual(retry.pendingForMe, mgrInbox2.pendingForMe);
  const unchanged = await env.call(leads.get, env.ctxAs(ID_SALES_A), { leadId: oppId });
  assert.equal(unchanged.ownerMemberId, meSalesA.member._id);
  assert.equal(unchanged.pendingTransferProcessId, task2.processId);

  const approved = await env.call(transfers.decide, env.ctxAs(ID_MANAGER), {
    processId: task2.processId,
    taskId: task2.taskId,
    decision: "approve",
    comment: "同意交接",
  });
  assert.equal(approved.status, "completed");

  for (const instance of ["organization", "permissions", "tags", "transferWorkflow"]) {
    assert.ok(env.calls.some((call) => call.instance === instance), instance);
  }
  assert.ok(env.calls.some(({ method, args }) => method === "getMemberByIdentity" && args.identityKey === ID_MANAGER.tokenIdentifier));
  assert.ok(env.calls.some(({ method, args }) => method === "check" && args.memberId === meSalesA.member._id));
  for (const handler of [assign, execute]) {
    assert.ok(handler.mock.callCount() > 0);
    for (const call of handler.mock.calls) assert.equal(call.arguments[0].ctx.db, env.db);
  }

  // SalesB now owns the opportunity and sees SalesA's historical note intact
  const detailAsB = await env.call(leads.get, env.ctxAs(ID_SALES_B), { leadId: oppId });
  assert.equal(detailAsB.ownerMemberId, meSalesB.member._id);
  assert.equal(detailAsB.pendingTransferProcessId, undefined);
  const originalNote = detailAsB.notes.find((n) => n.body === "转移前的关键跟进记录");
  assert.ok(originalNote);
  assert.equal(originalNote.authorNameSnapshot, "小林");

  // SalesA can no longer read it
  await assert.rejects(
    () => env.call(leads.get, env.ctxAs(ID_SALES_A), { leadId: oppId }),
    new RegExp(NOT_FOUND_OR_FORBIDDEN),
  );
});

test("Direct customer transfer with cascadeOpenLeads, activities & last-admin protection", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});

  const meAdmin = await env.call(session.me, env.ctxAs(ID_ADMIN), {});
  const meSalesA = await env.call(session.me, env.ctxAs(ID_SALES_A), {});
  const meSalesB = await env.call(session.me, env.ctxAs(ID_SALES_B), {});
  if (meAdmin.status !== "active" || meSalesA.status !== "active" || meSalesB.status !== "active") {
    throw new Error("Expected active");
  }

  // Activity completion writes timeline note & blocks double-complete
  const acts = await env.call(activities.list, env.ctxAs(ID_SALES_A), { onlyPending: true });
  assert.equal(acts.length, 1);
  const manager = env.ctxAs(ID_MANAGER);
  const managerSession = await env.call(session.me, manager, {});
  assert.equal(managerSession.status, "active");
  assert.ok((await env.call(activities.list, manager, {})).some((a) => a._id === acts[0]._id));
  const personal = await env.call(activities.list, manager, {
    assigneeMemberId: managerSession.member._id, onlyPending: true,
  });
  assert.ok(!personal.some((a) => a._id === acts[0]._id));
  await env.call(activities.complete, env.ctxAs(ID_SALES_A), {
    activityId: acts[0]._id,
    feedback: "已确认下周签约",
  });
  await assert.rejects(
    () => env.call(activities.complete, env.ctxAs(ID_SALES_A), { activityId: acts[0]._id }),
    /已完成/,
  );

  // Manager directly transfers SalesA's customer to SalesB with cascadeOpenLeads=true
  const custList = await env.call(customers.list, env.ctxAs(ID_SALES_A), {});
  const custId = custList[0]._id;
  const extra = await env.call(leads.create, env.ctxAs(ID_SALES_A), {
    type: "lead", name: "Open lead", expectedAmount: 0, customerId: custId,
  });
  const directRes = await env.call(transfers.direct, env.ctxAs(ID_MANAGER), {
    targetType: "customer",
    targetId: custId,
    fromMemberId: meSalesA.member._id,
    toMemberId: meSalesB.member._id,
    reason: "大客户区域归口调整",
    cascadeOpenLeads: true,
  });
  assert.equal(directRes.transferredCount, 3); // customer, open opportunity and open lead
  const transferred = await env.call(leads.get, env.ctxAs(ID_SALES_B), extra);
  assert.equal(transferred.ownerMemberId, meSalesB.member._id);

  // Replay direct transfer fails because fromMemberId no longer matches
  await assert.rejects(
    () =>
      env.call(transfers.direct, env.ctxAs(ID_MANAGER), {
        targetType: "customer",
        targetId: custId,
        fromMemberId: meSalesA.member._id,
        toMemberId: meSalesB.member._id,
        reason: "重复点击",
      }),
    new RegExp(NOT_FOUND_OR_FORBIDDEN),
  );

  // useLeads=false blocks creating new leads
  await env.call(settings.updateUseLeads, env.ctxAs(ID_ADMIN), { useLeads: false });
  await assert.rejects(
    () =>
      env.call(leads.create, env.ctxAs(ID_ADMIN), {
        type: "lead",
        name: "关闭后新建线索",
        expectedAmount: 10000,
      }),
    /已关闭线索功能/,
  );

  // Last-admin protection: revoking sole active crm_admin must fail
  const roles = await env.call(settings.listRoles, env.ctxAs(ID_ADMIN), {});
  const adminRole = roles.find((r) => r.key === "crm_admin")!;
  await assert.rejects(
    () =>
      env.call(settings.revokeRole, env.ctxAs(ID_ADMIN), {
        memberId: meAdmin.member._id,
        roleId: adminRole._id,
      }),
    /至少保留一名在职 CRM 管理员/,
  );

  // Audit logs exist and are admin-only
  const logs = await env.call(settings.listAuditLogs, env.ctxAs(ID_ADMIN), {});
  assert.ok(logs.length >= 1);
  await assert.rejects(
    () => env.call(settings.listAuditLogs, env.ctxAs(ID_SALES_A), {}),
    /无权执行此操作/,
  );
});

test("Tag systems isolate identical target IDs", async () => {
  const env = createTestEnv();
  const ctx = env.ctxAs(ID_ADMIN);
  const targetId = "shared";
  await ctx.runMutation(components.tags.api.set, { system: "leads", targetId, tags: ["lead"] });
  await ctx.runMutation(components.tags.api.set, { system: "customers", targetId, tags: ["customer"] });
  assert.deepEqual(await ctx.runQuery(components.tags.api.get, { system: "leads", targetId }), ["lead"]);
  assert.deepEqual(await ctx.runQuery(components.tags.api.get, { system: "customers", targetId }), ["customer"]);
});

test("CRM settings join organization and permission data and keep both tag dictionaries separate", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  const admin = env.ctxAs(ID_ADMIN);
  const org = await env.call(settings.getOrgTree, admin, {});
  const sales = org.members.find((member) => member.name === ID_SALES_A.name);
  assert.ok(sales);
  assert.equal(sales.managerName, ID_MANAGER.name);
  assert.equal(sales.departmentIds.length, 1);
  const role = (await env.call(settings.listRoles, admin, {})).find((item) => item.key === "sales");
  assert.ok(role?.members.some(({ memberId }) => memberId === sales._id));
  assert.ok(role?.permissions.some(({ permission }) => permission === "crm.lead.read"));
  const config = await env.call(settings.get, admin, {});
  assert.ok(config.leadTags.includes("重点项目"));
  assert.ok(!config.customerTags.includes("重点项目"));
  assert.ok(config.customerTags.includes("KA大客户"));
  assert.ok(!config.leadTags.includes("KA大客户"));
});

test("Initialization and session checks batch grants by role and member", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  const me = await env.call(session.me, env.ctxAs(ID_SALES_A), {});
  if (me.status !== "active") throw new Error("Expected active membership");
  assert.equal(env.calls.filter(({ method }) => method === "createRole").length, 3);
  assert.equal(env.calls.filter(({ method }) => method === "setRolePermission").length, 0);
  assert.equal(env.calls.filter(({ method }) => method === "checkMany").length, 1);
  assert.equal(env.calls.filter(({ method }) => method === "check").length, 0);
  assert.deepEqual(me.permissions["crm.lead.read"], { allowed: true, scopes: ["self"] });
  assert.deepEqual(me.permissions["crm.role.manage"], { allowed: false, scopes: [] });
});

test("CRM lists and details preserve tag assignment order", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  const admin = env.ctxAs(ID_ADMIN);
  const tags = ["Zulu", "Alpha"];
  const lead = await env.call(leads.create, admin, {
    type: "lead", name: "Tagged lead", expectedAmount: 0, tags,
  });
  await env.call(leads.create, admin, {
    type: "lead", name: "Tagged pool", expectedAmount: 0, ownerMemberId: null, tags,
  });
  const customer = await env.call(customers.create, admin, {
    name: "Tagged customer", primaryContact: { name: "Alex", phone: "123" }, tags,
  });

  assert.deepEqual({
    leads: (await env.call(leads.list, admin, { q: "Tagged lead" }))[0].tags,
    customers: (await env.call(customers.list, admin, { q: "Tagged customer" }))[0].tags,
    pool: (await env.call(pool.list, admin, { q: "Tagged pool" }))[0].tags,
    leadDetail: (await env.call(leads.get, admin, lead)).tags,
    customerDetail: (await env.call(customers.get, admin, customer)).tags,
  }, { leads: tags, customers: tags, pool: tags, leadDetail: tags, customerDetail: tags });
});

test("CRM lists request tags once for scoped records and preserve filtering", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  const sales = env.ctxAs(ID_SALES_A);
  const admin = env.ctxAs(ID_ADMIN);
  const offset = env.calls.length;
  const owned = await env.call(leads.list, sales, {});
  const companies = await env.call(customers.list, admin, {});
  const unassigned = await env.call(pool.list, admin, {});
  const queries = env.calls.slice(offset).filter(({ instance }) => instance === "tags");
  assert.equal(queries.length, 3);
  for (const [i, rows] of [owned, companies, unassigned].entries()) {
    assert.deepEqual(new Set(queries[i].args.targetIds as string[]), new Set(rows.map((row) => row._id)));
  }
  const filtered = await env.call(leads.list, sales, { tag: "重点项目" });
  assert.equal(filtered.length, 1);
  assert.ok(filtered[0].tags.includes("重点项目"));
  const customer = await env.call(customers.list, admin, { tag: "新能源" });
  assert.equal(customer.length, 1);
  assert.ok(customer[0].tags.includes("新能源"));
});

test("Organization picker batches department lookups and preserves fallback order", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  const admin = env.ctxAs(ID_ADMIN);
  const memberId = await admin.runMutation(components.organization.api.createMember, { name: "Unassigned" });
  for (const sortOrder of [2, 1]) {
    const departmentId = await admin.runMutation(components.organization.api.createDepartment, {
      name: `Department ${sortOrder}`,
    });
    await admin.runMutation(components.organization.api.setMemberDepartment, { memberId, departmentId, sortOrder });
  }
  const offset = env.calls.length;
  const members = await env.call(settings.listOrgPicker, admin, {});
  assert.equal(members.find((m) => m.memberId === memberId)?.departmentName, "Department 1");
  assert.equal(members.find((m) => m.name === ID_SALES_A.name)?.departmentName, "华东销售部");
  assert.equal(env.calls.slice(offset).filter(({ method }) => method === "getDepartment").length, 0);
});

test("Customer contacts, scoped linked records and conversion history", async () => {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  const sales = env.ctxAs(ID_SALES_A);
  const admin = env.ctxAs(ID_ADMIN);
  await assert.rejects(() => env.call(customers.create, sales, {
    name: "Missing contact", primaryContact: { name: " ", phone: "123" },
  }), { name: "BusinessError" });
  assert.equal((await env.call(customers.list, sales, { q: "Missing contact" })).length, 0);

  const customer = await env.call(customers.create, sales, {
    name: "Scoped customer", primaryContact: { name: "Alex", phone: "123" },
  });
  const lead = await env.call(leads.create, sales, {
    ...customer, type: "lead", name: "Owned", expectedAmount: 0,
  });
  await env.call(leads.create, admin, {
    ...customer, type: "opportunity", name: "Private", expectedAmount: 5000,
  });
  await env.call(leads.create, admin, {
    ...customer, type: "lead", name: "Unassigned", expectedAmount: 0, ownerMemberId: null,
  });
  const detail = await env.call(customers.get, sales, customer);
  assert.equal(detail.contacts[0].phone, "123");
  assert.deepEqual(detail.linkedLeads.map((row) => row.name).sort(), ["Owned", "Unassigned"]);
  assert.equal((await env.call(customers.list, sales, { q: "Scoped customer" }))[0].openLeadsCount, 2);
  assert.equal((await env.call(customers.get, admin, customer)).linkedLeads.length, 3);

  await env.call(leads.convert, sales, { ...lead, customerMode: "none" });
  const converted = await env.call(leads.get, sales, lead);
  assert.equal(converted.customerId, customer.customerId);
  assert.ok(converted.notes.some((note) => note.body.includes("保留原客户关联")));
});
