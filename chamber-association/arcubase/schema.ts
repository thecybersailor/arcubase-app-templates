import { defineSchema, defineTable } from "arcubase/server";
import { v } from "arcubase/values";

const listingKind = v.union(
  v.literal("supply"),
  v.literal("demand"),
  v.literal("enterprise"),
);

const reviewStatus = v.union(
  v.literal("draft"),
  v.literal("pending"),
  v.literal("published"),
  v.literal("rejected"),
  v.literal("closed"),
);

export default defineSchema({
  appSettings: defineTable({
    key: v.literal("default"),
    requireListingReview: v.boolean(),
    requireHelpReview: v.boolean(),
    requireDirectoryReview: v.boolean(),
    updatedAt: v.float64(),
    updatedByMemberId: v.optional(v.string()),
  }).index("by_key", ["key"]),

  industryCategories: defineTable({
    name: v.string(),
    icon: v.optional(v.string()),
    sortOrder: v.float64(),
    active: v.boolean(),
  }).index("by_sortOrder", ["sortOrder"]),

  memberProfiles: defineTable({
    memberId: v.string(),
    realName: v.string(),
    companyName: v.optional(v.string()),
    title: v.optional(v.string()),
    industry: v.optional(v.string()),
    region: v.optional(v.string()),
    phone: v.optional(v.string()),
    email: v.optional(v.string()),
    bio: v.optional(v.string()),
    avatarUrl: v.optional(v.string()),
    verified: v.boolean(),
    verifiedAt: v.optional(v.float64()),
    showRealName: v.boolean(),
    showPhone: v.boolean(),
    directoryVisible: v.boolean(),
    directoryStatus: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
    ),
    membershipTier: v.optional(v.string()),
    duesStatus: v.union(
      v.literal("unpaid"),
      v.literal("paid"),
      v.literal("exempt"),
    ),
    pointsBalance: v.float64(),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_memberId", ["memberId"])
    .index("by_verified", ["verified"])
    .index("by_directory", ["directoryVisible", "directoryStatus"])
    .index("by_industry", ["industry"])
    .index("by_region", ["region"]),

  assistantLinks: defineTable({
    principalMemberId: v.string(),
    assistantMemberId: v.string(),
    permissions: v.array(v.string()),
    active: v.boolean(),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_principal", ["principalMemberId"])
    .index("by_assistant", ["assistantMemberId"]),

  banners: defineTable({
    title: v.string(),
    imageUrl: v.string(),
    linkUrl: v.optional(v.string()),
    sortOrder: v.float64(),
    active: v.boolean(),
    createdAt: v.float64(),
  }).index("by_active_sort", ["active", "sortOrder"]),

  listings: defineTable({
    kind: listingKind,
    title: v.string(),
    description: v.string(),
    industryCategoryId: v.optional(v.id("industryCategories")),
    industryName: v.optional(v.string()),
    priceText: v.optional(v.string()),
    quantityText: v.optional(v.string()),
    paymentMethod: v.optional(v.string()),
    imageUrls: v.array(v.string()),
    status: reviewStatus,
    urgent: v.boolean(),
    pinned: v.boolean(),
    ownerMemberId: v.string(),
    ownerNameSnapshot: v.string(),
    companyNameSnapshot: v.optional(v.string()),
    rejectReason: v.optional(v.string()),
    publishedAt: v.optional(v.float64()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_kind_status", ["kind", "status"])
    .index("by_owner", ["ownerMemberId"])
    .index("by_status_updated", ["status", "updatedAt"])
    .index("by_pinned", ["pinned", "updatedAt"]),

  listingMatches: defineTable({
    listingId: v.id("listings"),
    counterpartListingId: v.optional(v.id("listings")),
    initiatorMemberId: v.string(),
    counterpartMemberId: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("accepted"),
      v.literal("completed"),
      v.literal("cancelled"),
    ),
    note: v.optional(v.string()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
    completedAt: v.optional(v.float64()),
  })
    .index("by_listing", ["listingId"])
    .index("by_initiator", ["initiatorMemberId"])
    .index("by_counterpart", ["counterpartMemberId"])
    .index("by_status", ["status"]),

  favorites: defineTable({
    memberId: v.string(),
    targetType: v.union(
      v.literal("listing"),
      v.literal("event"),
      v.literal("member"),
      v.literal("help"),
    ),
    targetId: v.string(),
    createdAt: v.float64(),
  })
    .index("by_member_type", ["memberId", "targetType"])
    .index("by_target", ["targetType", "targetId"]),

  helpRequests: defineTable({
    category: v.string(),
    title: v.string(),
    description: v.string(),
    anonymous: v.boolean(),
    urgent: v.boolean(),
    pinned: v.boolean(),
    status: reviewStatus,
    ownerMemberId: v.string(),
    ownerNameSnapshot: v.string(),
    rejectReason: v.optional(v.string()),
    publishedAt: v.optional(v.float64()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_status", ["status"])
    .index("by_owner", ["ownerMemberId"])
    .index("by_category_status", ["category", "status"]),

  helpResponses: defineTable({
    helpRequestId: v.id("helpRequests"),
    responderMemberId: v.string(),
    responderNameSnapshot: v.string(),
    body: v.string(),
    thanksNote: v.optional(v.string()),
    rating: v.optional(v.float64()),
    createdAt: v.float64(),
  }).index("by_help", ["helpRequestId"]),

  events: defineTable({
    title: v.string(),
    summary: v.string(),
    description: v.string(),
    templateKey: v.optional(v.string()),
    location: v.optional(v.string()),
    startsAt: v.float64(),
    endsAt: v.float64(),
    coverUrl: v.optional(v.string()),
    requireRegistrationReview: v.boolean(),
    registrationFields: v.array(
      v.object({
        key: v.string(),
        label: v.string(),
        required: v.boolean(),
      }),
    ),
    tags: v.array(v.string()),
    sponsors: v.array(
      v.object({
        name: v.string(),
        note: v.optional(v.string()),
      }),
    ),
    status: reviewStatus,
    pinned: v.boolean(),
    ownerMemberId: v.string(),
    ownerNameSnapshot: v.string(),
    rejectReason: v.optional(v.string()),
    publishedAt: v.optional(v.float64()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_status_starts", ["status", "startsAt"])
    .index("by_owner", ["ownerMemberId"])
    .index("by_pinned", ["pinned", "startsAt"]),

  eventRegistrations: defineTable({
    eventId: v.id("events"),
    memberId: v.string(),
    memberNameSnapshot: v.string(),
    answers: v.array(
      v.object({
        key: v.string(),
        value: v.string(),
      }),
    ),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("rejected"),
      v.literal("cancelled"),
      v.literal("attended"),
    ),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_event", ["eventId"])
    .index("by_member", ["memberId"])
    .index("by_event_member", ["eventId", "memberId"]),

  feedInteractions: defineTable({
    targetType: v.union(v.literal("event"), v.literal("listing"), v.literal("help")),
    targetId: v.string(),
    memberId: v.string(),
    memberNameSnapshot: v.string(),
    kind: v.union(
      v.literal("like"),
      v.literal("comment"),
      v.literal("share"),
      v.literal("favorite"),
    ),
    body: v.optional(v.string()),
    createdAt: v.float64(),
  })
    .index("by_target", ["targetType", "targetId"])
    .index("by_member_kind", ["memberId", "kind"]),

  contactTags: defineTable({
    ownerMemberId: v.string(),
    contactMemberId: v.string(),
    tag: v.string(),
    createdAt: v.float64(),
  })
    .index("by_owner", ["ownerMemberId"])
    .index("by_owner_contact", ["ownerMemberId", "contactMemberId"]),

  conversations: defineTable({
    memberAId: v.string(),
    memberBId: v.string(),
    lastMessageAt: v.float64(),
    lastPreview: v.string(),
    createdAt: v.float64(),
  })
    .index("by_memberA", ["memberAId", "lastMessageAt"])
    .index("by_memberB", ["memberBId", "lastMessageAt"]),

  directMessages: defineTable({
    conversationId: v.id("conversations"),
    senderMemberId: v.string(),
    body: v.string(),
    createdAt: v.float64(),
  }).index("by_conversation", ["conversationId", "createdAt"]),

  newsPosts: defineTable({
    title: v.string(),
    summary: v.string(),
    body: v.string(),
    coverUrl: v.optional(v.string()),
    status: v.union(v.literal("draft"), v.literal("published")),
    authorMemberId: v.string(),
    publishedAt: v.optional(v.float64()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_status_published", ["status", "publishedAt"]),

  pointRules: defineTable({
    key: v.string(),
    label: v.string(),
    points: v.float64(),
    active: v.boolean(),
  }).index("by_key", ["key"]),

  badges: defineTable({
    key: v.string(),
    name: v.string(),
    description: v.string(),
    icon: v.optional(v.string()),
  }).index("by_key", ["key"]),

  memberBadges: defineTable({
    memberId: v.string(),
    badgeKey: v.string(),
    awardedAt: v.float64(),
  })
    .index("by_member", ["memberId"])
    .index("by_badge", ["badgeKey"]),

  redemptions: defineTable({
    memberId: v.string(),
    title: v.string(),
    pointsSpent: v.float64(),
    status: v.union(
      v.literal("requested"),
      v.literal("fulfilled"),
      v.literal("cancelled"),
    ),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  }).index("by_member", ["memberId"]),

  feedbackTickets: defineTable({
    memberId: v.string(),
    memberNameSnapshot: v.string(),
    subject: v.string(),
    body: v.string(),
    status: v.union(
      v.literal("open"),
      v.literal("answered"),
      v.literal("closed"),
    ),
    adminReply: v.optional(v.string()),
    createdAt: v.float64(),
    updatedAt: v.float64(),
  })
    .index("by_member", ["memberId"])
    .index("by_status", ["status"]),

  auditLogs: defineTable({
    actorMemberId: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    detail: v.optional(v.string()),
    createdAt: v.float64(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_actor", ["actorMemberId"]),
});
