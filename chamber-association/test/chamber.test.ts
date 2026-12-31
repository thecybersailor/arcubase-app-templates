import test from "node:test";
import assert from "node:assert/strict";
import * as session from "../arcubase/session.js";
import * as listings from "../arcubase/listings.js";
import * as help from "../arcubase/help.js";
import * as events from "../arcubase/events.js";
import * as directory from "../arcubase/directory.js";
import * as demo from "../arcubase/demo.js";
import * as admin from "../arcubase/admin.js";
import { createTestEnv } from "./harness.js";

const ID_ADMIN = { tokenIdentifier: "demo|linqihang", name: "林启航", email: "linqihang@example.com" };
const ID_MEMBER = { tokenIdentifier: "demo|chenjiahe", name: "陈嘉禾", email: "chenjiahe@example.com" };
const ID_MEMBER2 = { tokenIdentifier: "demo|hanzhiqiu", name: "韩知秋", email: "hanzhiqiu@example.com" };

async function seeded() {
  const env = createTestEnv();
  await env.call(demo.seed, env.ctxAs(null, { dev: true }), {});
  return env;
}

test("session: anonymous and verified member ready state", async () => {
  const env = await seeded();
  const anon = await env.call(session.me, env.ctxAs(null), {});
  assert.equal(anon.status, "unauthenticated");

  const admin = await env.call(session.me, env.ctxAs(ID_ADMIN), {});
  assert.equal(admin.status, "ready");
  if (admin.status === "ready") {
    assert.equal(admin.verified, true);
    assert.ok(admin.permissions["chamber.admin.read"].allowed);
  }
});

test("listings: unverified gate, publish review and match", async () => {
  const env = await seeded();
  const published = await env.call(listings.listPublished, env.ctxAs(ID_MEMBER), {});
  assert.ok(published.length >= 2);

  const pendingBefore = await env.call(listings.listPendingReview, env.ctxAs(ID_ADMIN), {});
  assert.ok(pendingBefore.length >= 1);

  const created = await env.call(
    listings.create,
    env.ctxAs(ID_MEMBER2),
    {
      kind: "supply",
      title: "数据标注服务",
      description: "支持多语种标注外包",
      urgent: true,
      submit: true,
    },
  );
  assert.ok(created);

  const pending = await env.call(listings.listPendingReview, env.ctxAs(ID_ADMIN), {});
  assert.ok(pending.some((row: { title: string }) => row.title === "数据标注服务"));

  await env.call(listings.review, env.ctxAs(ID_ADMIN), {
    listingId: created,
    decision: "approve",
  });

  const market = await env.call(listings.listPublished, env.ctxAs(ID_MEMBER), {
    q: "数据标注",
  });
  assert.equal(market.length, 1);

  const target = market[0];
  const matchId = await env.call(listings.requestMatch, env.ctxAs(ID_MEMBER), {
    listingId: target._id,
    note: "希望合作",
  });
  await env.call(listings.decideMatch, env.ctxAs(ID_MEMBER2), {
    matchId,
    decision: "complete",
  });
});

test("help and events flows", async () => {
  const env = await seeded();
  const helpId = await env.call(help.create, env.ctxAs(ID_MEMBER), {
    category: "人才招聘",
    title: "招聘销售负责人",
    description: "需要有协会资源的人选",
    urgent: false,
  });
  await env.call(help.review, env.ctxAs(ID_ADMIN), {
    helpRequestId: helpId,
    decision: "approve",
  });
  const responseId = await env.call(help.respond, env.ctxAs(ID_MEMBER2), {
    helpRequestId: helpId,
    body: "我可以推荐一位候选人",
  });
  await env.call(help.thank, env.ctxAs(ID_MEMBER), {
    responseId,
    thanksNote: "非常感谢",
    rating: 5,
  });

  const eventId = await env.call(events.create, env.ctxAs(ID_MEMBER), {
    title: "出海分享会",
    summary: "制造企业出海经验",
    description: "分享东南亚渠道搭建经验",
    startsAt: Date.now() + 86400000,
    endsAt: Date.now() + 86400000 + 7200000,
    requireRegistrationReview: true,
    tags: ["分享"],
  });
  await env.call(events.review, env.ctxAs(ID_ADMIN), {
    eventId,
    decision: "approve",
  });
  const regId = await env.call(events.register, env.ctxAs(ID_MEMBER2), {
    eventId,
    answers: [{ key: "phone", value: "13900001111" }],
  });
  await env.call(events.decideRegistration, env.ctxAs(ID_MEMBER), {
    registrationId: regId,
    decision: "approve",
  });
});

test("directory search and admin overview", async () => {
  const env = await seeded();
  const result = await env.call(directory.search, env.ctxAs(ID_MEMBER), {
    industry: "数字科技",
  });
  assert.ok(result.members.length >= 1);
  const overview = await env.call(admin.overview, env.ctxAs(ID_ADMIN), {});
  assert.ok(overview.members >= 5);
  assert.ok(overview.publishedListings >= 1);
});
