import { businessError } from "arcubase/server";
import { v } from "arcubase/values";
import { mutation } from "./_generated/server.js";
import { components } from "./_generated/api.js";
import { ROLE_KEYS } from "./lib/constants.js";
import { ensureBaseConfig } from "./lib/helpers.js";

/**
 * Seed fictional chamber data for local development.
 * Run: npx arcubase run --dev demo:seed
 * Pass identities from Arcubase Local so password login maps to demo members.
 */
export const seed = mutation({
  args: {
    identities: v.optional(
      v.object({
        admin: v.string(),
        staff: v.string(),
        chenjiahe: v.string(),
        zhaowenshu: v.string(),
        hanzhiqiu: v.string(),
        linyutong: v.optional(v.string()),
        sunqiming: v.optional(v.string()),
        wuyan: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { identities }) => {
    if (ctx.auth.identity.mode !== "anonymous" || ctx.auth.identity.actor !== "admin") {
      throw businessError("Use the local development runner.");
    }
    const existingMembers = await ctx.runQuery(components.organization.api.listMembers, {});
    if (existingMembers.length > 0) {
      return { seeded: false, reason: "already_initialized" as const };
    }

    const roleIds = await ensureBaseConfig(ctx);
    const council = await ctx.runMutation(components.organization.api.createDepartment, {
      name: "理事会",
      sortOrder: 10,
    });
    const service = await ctx.runMutation(components.organization.api.createDepartment, {
      name: "会员服务部",
      sortOrder: 20,
      parentId: council,
    });

    async function createPerson(
      name: string,
      dept: typeof council,
      roleKey: string,
      identityKey: string,
      profile: {
        companyName?: string;
        title?: string;
        industry?: string;
        region?: string;
        tier?: string;
        verified?: boolean;
        directoryStatus?: "pending" | "approved" | "rejected";
        points?: number;
      },
    ) {
      const memberId = await ctx.runMutation(components.organization.api.createMember, {
        name,
        departmentId: dept,
      });
      await ctx.runMutation(components.organization.api.setMemberDepartment, {
        memberId,
        departmentId: dept,
        isLeader: roleKey === ROLE_KEYS.admin || roleKey === ROLE_KEYS.staff,
      });
      await ctx.runMutation(components.organization.api.bindIdentity, {
        memberId,
        identityKey,
      });
      const roleId = roleIds.get(roleKey);
      if (roleId) {
        await ctx.runMutation(components.permissions.api.assignRole, {
          memberId,
          roleId: roleId as never,
        });
      }
      const now = Date.now();
      const verified = profile.verified !== false;
      await ctx.db.insert("memberProfiles", {
        memberId,
        realName: name,
        companyName: profile.companyName,
        title: profile.title,
        industry: profile.industry,
        region: profile.region,
        phone: "1380000" + String(1000 + name.length * 17).slice(-4),
        email: name + "@example.com",
        bio: (profile.companyName ?? "") + " · " + (profile.title ?? "会员"),
        verified,
        ...(verified ? { verifiedAt: now } : {}),
        showRealName: true,
        showPhone: false,
        directoryVisible: true,
        directoryStatus: profile.directoryStatus ?? (verified ? "approved" : "pending"),
        membershipTier: profile.tier ?? "会员",
        duesStatus: verified ? "paid" : "unpaid",
        pointsBalance: profile.points ?? 80,
        createdAt: now,
        updatedAt: now,
      });
      return memberId;
    }

    const adminId = await createPerson(
      "林启航",
      council,
      ROLE_KEYS.admin,
      identities?.admin ?? "demo|linqihang",
      { companyName: "启航资本", title: "理事长", industry: "金融服务", region: "上海", tier: "理事", points: 260 },
    );
    const staffId = await createPerson(
      "周婉清",
      service,
      ROLE_KEYS.staff,
      identities?.staff ?? "demo|zhouwanqing",
      { companyName: "协会秘书处", title: "会务主任", industry: "商务服务", region: "上海", tier: "工作人员", points: 140 },
    );
    const m1 = await createPerson(
      "陈嘉禾",
      service,
      ROLE_KEYS.member,
      identities?.chenjiahe ?? "demo|chenjiahe",
      { companyName: "嘉禾智能装备", title: "董事长", industry: "智能制造", region: "苏州", tier: "理事", points: 180 },
    );
    const m2 = await createPerson(
      "赵闻书",
      service,
      ROLE_KEYS.member,
      identities?.zhaowenshu ?? "demo|zhaowenshu",
      { companyName: "闻书医疗", title: "创始人", industry: "医疗健康", region: "杭州", tier: "会员", points: 120 },
    );
    const m3 = await createPerson(
      "韩知秋",
      service,
      ROLE_KEYS.member,
      identities?.hanzhiqiu ?? "demo|hanzhiqiu",
      { companyName: "知秋数字", title: "CEO", industry: "数字科技", region: "上海", tier: "会员", points: 150 },
    );
    const m4 = await createPerson(
      "林雨桐",
      service,
      ROLE_KEYS.member,
      identities?.linyutong ?? "demo|linyutong",
      { companyName: "雨桐文旅", title: "总经理", industry: "文旅消费", region: "南京", tier: "会员", points: 90 },
    );
    const m5 = await createPerson(
      "孙启明",
      service,
      ROLE_KEYS.member,
      identities?.sunqiming ?? "demo|sunqiming",
      { companyName: "启明商务咨询", title: "合伙人", industry: "商务服务", region: "上海", tier: "会员", points: 70 },
    );
    const m6 = await createPerson(
      "吴岚",
      service,
      ROLE_KEYS.member,
      identities?.wuyan ?? "demo|wuyan",
      { companyName: "岚山供应链", title: "副总裁", industry: "智能制造", region: "无锡", tier: "理事", points: 110 },
    );
    const pendingMember = await createPerson(
      "郑晓岚",
      service,
      ROLE_KEYS.member,
      "demo|zhengxiaolan",
      {
        companyName: "晓岚设计",
        title: "创始人",
        industry: "商务服务",
        region: "杭州",
        tier: "会员",
        verified: false,
        directoryStatus: "pending",
        points: 0,
      },
    );

    const industries = await ctx.db.query("industryCategories").collect();
    const byName = new Map(industries.map((i: { name: string; _id: string }) => [i.name, i._id]));
    const now = Date.now();
    const day = 86400000;

    await ctx.db.insert("banners", {
      title: "春季会员供需对接会",
      imageUrl: "https://images.example.com/chamber-banner-1.jpg",
      linkUrl: "/events",
      sortOrder: 10,
      active: true,
      createdAt: now,
    });
    await ctx.db.insert("banners", {
      title: "新会员入会与权益说明",
      imageUrl: "https://images.example.com/chamber-banner-2.jpg",
      linkUrl: "/mine",
      sortOrder: 20,
      active: true,
      createdAt: now,
    });

    type ListingSeed = {
      kind: "supply" | "demand" | "enterprise";
      title: string;
      description: string;
      industry: string;
      priceText?: string;
      quantityText?: string;
      paymentMethod?: string;
      status: "published" | "pending" | "rejected";
      urgent?: boolean;
      pinned?: boolean;
      owner: string;
      ownerName: string;
      company: string;
      age: number;
    };

    const listingSeeds: ListingSeed[] = [
      {
        kind: "supply",
        title: "精密结构件代工产能开放",
        description: "嘉禾智能装备现有两条精密结构件产线，可承接小批量试制与稳定量产，支持来图加工。",
        industry: "智能制造",
        priceText: "按图纸报价",
        quantityText: "月产能 8000 套",
        paymentMethod: "月结 30 天",
        status: "published",
        pinned: true,
        owner: m1,
        ownerName: "陈嘉禾",
        company: "嘉禾智能装备",
        age: 2,
      },
      {
        kind: "demand",
        title: "寻求区域医疗渠道合作伙伴",
        description: "闻书医疗计划拓展长三角基层医疗机构渠道，寻找有医院资源的合作伙伴共同开拓。",
        industry: "医疗健康",
        priceText: "面议",
        quantityText: "首年 3 个城市",
        paymentMethod: "项目分成",
        status: "published",
        urgent: true,
        owner: m2,
        ownerName: "赵闻书",
        company: "闻书医疗",
        age: 1,
      },
      {
        kind: "enterprise",
        title: "知秋数字 · 企业数字化转型服务",
        description: "为制造与流通企业提供数据中台、会员运营和渠道协同系统实施。",
        industry: "数字科技",
        priceText: "项目制",
        quantityText: "可并行 4 个项目",
        paymentMethod: "分期支付",
        status: "published",
        owner: m3,
        ownerName: "韩知秋",
        company: "知秋数字",
        age: 3,
      },
      {
        kind: "supply",
        title: "长三角仓储与干线配送合作",
        description: "岚山供应链开放苏州、无锡两处仓配能力，支持会员企业共享仓与定时达配送。",
        industry: "智能制造",
        priceText: "按票结算",
        quantityText: "日处理 1200 单",
        paymentMethod: "月结",
        status: "published",
        owner: m6,
        ownerName: "吴岚",
        company: "岚山供应链",
        age: 4,
      },
      {
        kind: "demand",
        title: "寻找品牌活动场地与执行团队",
        description: "雨桐文旅计划在南京举办会员沙龙，需要可容纳 80 人的场地和现场执行。",
        industry: "文旅消费",
        priceText: "预算 6 万以内",
        quantityText: "1 场",
        paymentMethod: "预付 50%",
        status: "published",
        owner: m4,
        ownerName: "林雨桐",
        company: "雨桐文旅",
        age: 1,
      },
      {
        kind: "enterprise",
        title: "启明商务 · 会员企业合规顾问",
        description: "为成长型企业提供合同审查、股权安排和跨境合规咨询，面向协会会员提供优先档期。",
        industry: "商务服务",
        priceText: "顾问年费",
        paymentMethod: "年付",
        status: "published",
        owner: m5,
        ownerName: "孙启明",
        company: "启明商务咨询",
        age: 5,
      },
      {
        kind: "supply",
        title: "工业视觉质检方案联合试点",
        description: "可提供产线视觉检测方案设计、样机部署和三个月陪跑，适合离散制造会员。",
        industry: "数字科技",
        priceText: "试点价面议",
        quantityText: "2 条产线",
        paymentMethod: "验收后结算",
        status: "published",
        urgent: true,
        owner: m3,
        ownerName: "韩知秋",
        company: "知秋数字",
        age: 0,
      },
      {
        kind: "demand",
        title: "急需工业视觉检测方案",
        description: "产线升级需要工业视觉质检，希望一周内对接供应商并安排现场评估。",
        industry: "智能制造",
        priceText: "面议",
        status: "pending",
        urgent: true,
        owner: m6,
        ownerName: "吴岚",
        company: "岚山供应链",
        age: 0,
      },
      {
        kind: "supply",
        title: "会员企业财税共享服务",
        description: "面向协会会员提供月度记账、汇算清缴和发票合规辅导。",
        industry: "商务服务",
        priceText: "按户报价",
        status: "pending",
        owner: m5,
        ownerName: "孙启明",
        company: "启明商务咨询",
        age: 0,
      },
    ];

    const listingIds: string[] = [];
    for (const item of listingSeeds) {
      const ts = now - item.age * day;
      const id = await ctx.db.insert("listings", {
        kind: item.kind,
        title: item.title,
        description: item.description,
        ...(byName.get(item.industry) ? { industryCategoryId: byName.get(item.industry) as never } : {}),
        industryName: item.industry,
        ...(item.priceText ? { priceText: item.priceText } : {}),
        ...(item.quantityText ? { quantityText: item.quantityText } : {}),
        ...(item.paymentMethod ? { paymentMethod: item.paymentMethod } : {}),
        imageUrls: [],
        status: item.status,
        urgent: Boolean(item.urgent),
        pinned: Boolean(item.pinned),
        ownerMemberId: item.owner,
        ownerNameSnapshot: item.ownerName,
        companyNameSnapshot: item.company,
        ...(item.status === "published" ? { publishedAt: ts } : {}),
        createdAt: ts,
        updatedAt: ts,
      });
      listingIds.push(id);
    }

    await ctx.db.insert("listingMatches", {
      listingId: listingIds[0] as never,
      initiatorMemberId: m3,
      counterpartMemberId: m1,
      status: "completed",
      note: "已完成样件试制对接",
      createdAt: now - 8 * day,
      updatedAt: now - 6 * day,
      completedAt: now - 6 * day,
    });
    await ctx.db.insert("listingMatches", {
      listingId: listingIds[1] as never,
      initiatorMemberId: m5,
      counterpartMemberId: m2,
      status: "accepted",
      note: "双方已交换渠道资料",
      createdAt: now - 2 * day,
      updatedAt: now - day,
    });
    await ctx.db.insert("listingMatches", {
      listingId: listingIds[3] as never,
      initiatorMemberId: m1,
      counterpartMemberId: m6,
      status: "pending",
      note: "希望了解共享仓报价",
      createdAt: now - day,
      updatedAt: now - day,
    });

    const help1 = await ctx.db.insert("helpRequests", {
      category: "融资对接",
      title: "寻找产业投资人交流",
      description: "医疗器械二轮融资，希望认识关注医疗健康赛道的会员。",
      anonymous: false,
      urgent: false,
      pinned: false,
      status: "published",
      ownerMemberId: m2,
      ownerNameSnapshot: "赵闻书",
      publishedAt: now - 5 * day,
      createdAt: now - 5 * day,
      updatedAt: now - 5 * day,
    });
    const help2 = await ctx.db.insert("helpRequests", {
      category: "法律咨询",
      title: "跨境合同审查求助",
      description: "匿名求助：需要熟悉跨境货物合同的律师会员建议。",
      anonymous: true,
      urgent: true,
      pinned: true,
      status: "published",
      ownerMemberId: m1,
      ownerNameSnapshot: "陈嘉禾",
      publishedAt: now - 2 * day,
      createdAt: now - 2 * day,
      updatedAt: now - 2 * day,
    });
    const help3 = await ctx.db.insert("helpRequests", {
      category: "人才招聘",
      title: "推荐有渠道经验的销售负责人",
      description: "制造企业准备开拓华东渠道，希望会员推荐合适人选或介绍合作猎头。",
      anonymous: false,
      urgent: false,
      pinned: false,
      status: "published",
      ownerMemberId: m6,
      ownerNameSnapshot: "吴岚",
      publishedAt: now - day,
      createdAt: now - day,
      updatedAt: now - day,
    });
    await ctx.db.insert("helpRequests", {
      category: "政策申报",
      title: "专精特新申报材料辅导",
      description: "希望有申报经验的会员协助梳理材料清单和时间节点。",
      anonymous: false,
      urgent: false,
      pinned: false,
      status: "pending",
      ownerMemberId: m4,
      ownerNameSnapshot: "林雨桐",
      createdAt: now - 3600000,
      updatedAt: now - 3600000,
    });

    await ctx.db.insert("helpResponses", {
      helpRequestId: help1,
      responderMemberId: adminId,
      responderNameSnapshot: "林启航",
      body: "可以介绍两位关注医疗器械的产业投资人，建议先准备一页项目摘要。",
      thanksNote: "感谢引荐，已约下周交流。",
      rating: 5,
      createdAt: now - 4 * day,
    });
    await ctx.db.insert("helpResponses", {
      helpRequestId: help2,
      responderMemberId: m5,
      responderNameSnapshot: "孙启明",
      body: "跨境货物合同建议补充验收标准和争议解决地，我可以协助看一版条款。",
      createdAt: now - day,
    });
    await ctx.db.insert("helpResponses", {
      helpRequestId: help3,
      responderMemberId: m4,
      responderNameSnapshot: "林雨桐",
      body: "我这边有一位做过区域渠道的候选人，方便的话可以安排线上沟通。",
      thanksNote: "谢谢推荐。",
      rating: 4,
      createdAt: now - 12 * 3600000,
    });

    async function addEvent(input: {
      title: string;
      summary: string;
      description: string;
      location: string;
      startOffset: number;
      tags: string[];
      status: "published" | "pending";
      pinned?: boolean;
      owner: string;
      ownerName: string;
      review?: boolean;
    }) {
      const startsAt = now + input.startOffset * day;
      return ctx.db.insert("events", {
        title: input.title,
        summary: input.summary,
        description: input.description,
        templateKey: "salon",
        location: input.location,
        startsAt,
        endsAt: startsAt + 2 * 3600000,
        requireRegistrationReview: input.review ?? true,
        registrationFields: [
          { key: "phone", label: "联系电话", required: true },
          { key: "topic", label: "希望交流的话题", required: false },
        ],
        tags: input.tags,
        sponsors: [{ name: "启航资本", note: "场地支持" }],
        status: input.status,
        pinned: Boolean(input.pinned),
        ownerMemberId: input.owner,
        ownerNameSnapshot: input.ownerName,
        publishedAt: input.status === "published" ? now - day : undefined,
        createdAt: now - day,
        updatedAt: now - day,
      });
    }

    const event1 = await addEvent({
      title: "长三角会员早餐会",
      summary: "围绕制造升级与渠道协同交流",
      description: "邀请制造、医疗、数字科技会员分享近期合作机会，现场开放一对一对接。",
      location: "上海静安 · 会员中心",
      startOffset: 3,
      tags: ["线下", "对接", "早餐会"],
      status: "published",
      pinned: true,
      owner: staffId,
      ownerName: "周婉清",
    });
    const event2 = await addEvent({
      title: "医疗健康会员闭门交流",
      summary: "渠道合规与基层医疗机构合作",
      description: "面向医疗健康会员，讨论渠道拓展中的合规要点和合作模式。",
      location: "杭州西湖 · 会员驿站",
      startOffset: 6,
      tags: ["闭门", "医疗"],
      status: "published",
      owner: m2,
      ownerName: "赵闻书",
    });
    const event3 = await addEvent({
      title: "数字化转型案例分享",
      summary: "制造企业数据中台落地经验",
      description: "知秋数字分享三个会员企业的数字化改造路径，并开放答疑。",
      location: "线上会议",
      startOffset: 9,
      tags: ["线上", "分享"],
      status: "published",
      owner: m3,
      ownerName: "韩知秋",
      review: false,
    });
    const event4 = await addEvent({
      title: "春季供需对接会",
      summary: "集中展示会员供需与合作项目",
      description: "按行业设置对接桌，会员可提前报名并提交希望对接的方向。",
      location: "苏州工业园区 · 会议中心",
      startOffset: 14,
      tags: ["线下", "供需", "对接会"],
      status: "published",
      owner: staffId,
      ownerName: "周婉清",
    });
    await addEvent({
      title: "新会员欢迎茶叙",
      summary: "介绍协会服务与近期活动安排",
      description: "面向新入会会员，说明实名、供需发布和活动报名流程。",
      location: "上海静安 · 会员中心",
      startOffset: 4,
      tags: ["新会员"],
      status: "pending",
      owner: m4,
      ownerName: "林雨桐",
    });

    const regs: Array<[typeof event1, string, string, "approved" | "pending" | "attended"]> = [
      [event1, m1, "陈嘉禾", "approved"],
      [event1, m3, "韩知秋", "pending"],
      [event1, m6, "吴岚", "approved"],
      [event2, m5, "孙启明", "approved"],
      [event2, m4, "林雨桐", "pending"],
      [event3, m1, "陈嘉禾", "approved"],
      [event3, m2, "赵闻书", "attended"],
      [event4, m6, "吴岚", "approved"],
      [event4, m3, "韩知秋", "pending"],
    ];
    for (const [eventId, memberId, name, status] of regs) {
      await ctx.db.insert("eventRegistrations", {
        eventId,
        memberId,
        memberNameSnapshot: name,
        answers: [{ key: "phone", value: "13800001111" }],
        status,
        createdAt: now - day,
        updatedAt: now - day,
      });
    }

    const feeds: Array<[typeof event1, string, string, "like" | "comment" | "share" | "favorite", string?]> = [
      [event1, m1, "陈嘉禾", "like"],
      [event1, m6, "吴岚", "comment", "希望现场安排精密制造和供应链的对接桌。"],
      [event1, m4, "林雨桐", "comment", "可以带上活动执行团队一起交流。"],
      [event1, m2, "赵闻书", "favorite"],
      [event2, m5, "孙启明", "comment", "合规问题建议提前收集案例。"],
      [event3, m1, "陈嘉禾", "like"],
      [event3, m6, "吴岚", "share"],
      [event4, staffId, "周婉清", "comment", "报名截止前会统一确认对接意向。"],
    ];
    for (const [eventId, memberId, name, kind, body] of feeds) {
      await ctx.db.insert("feedInteractions", {
        targetType: "event",
        targetId: eventId,
        memberId,
        memberNameSnapshot: name,
        kind,
        ...(body ? { body } : {}),
        createdAt: now - 6 * 3600000,
      });
    }

    await ctx.db.insert("newsPosts", {
      title: "本月会员权益更新",
      summary: "新增法律顾问值班与活动报名积分奖励",
      body: "自本月起，会员参加协会认证活动可获得积分，可用于兑换会议室与顾问咨询时段。",
      status: "published",
      authorMemberId: staffId,
      publishedAt: now - 6 * 3600000,
      createdAt: now - 6 * 3600000,
      updatedAt: now - 6 * 3600000,
    });
    await ctx.db.insert("newsPosts", {
      title: "春季供需对接会开放报名",
      summary: "苏州场次面向全体实名会员开放",
      body: "请在活动页提交报名，主办方审核通过后发送行程提醒。",
      status: "published",
      authorMemberId: staffId,
      publishedAt: now - 2 * day,
      createdAt: now - 2 * day,
      updatedAt: now - 2 * day,
    });

    await ctx.db.insert("contactTags", {
      ownerMemberId: adminId,
      contactMemberId: m3,
      tag: "数字化合作",
      createdAt: now,
    });
    await ctx.db.insert("contactTags", {
      ownerMemberId: adminId,
      contactMemberId: m1,
      tag: "重点联系",
      createdAt: now,
    });
    await ctx.db.insert("contactTags", {
      ownerMemberId: adminId,
      contactMemberId: m6,
      tag: "供应链",
      createdAt: now,
    });



    const conv = await ctx.db.insert("conversations", {
      memberAId: adminId < m1 ? adminId : m1,
      memberBId: adminId < m1 ? m1 : adminId,
      lastMessageAt: now - 3600000,
      lastPreview: "下周早餐会可以一起过去看看对接桌。",
      createdAt: now - day,
    });


    return {
      seeded: true,
      members: { adminId, staffId, m1, m2, m3, m4, m5, m6, pendingMember },
    };
  },
});
