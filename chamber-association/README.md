# @arcubase-templates/chamber-association

Chamber and association member service platform for chambers of commerce, industry associations, federations, alumni associations, and similar membership organizations.

The template focuses on verified members who publish supply and demand, network through a searchable directory, request help, host activities, earn points, and manage assistant sub-accounts. Staff review listings, directory profiles, help requests, and events before they go live.

| Instance | Responsibility |
| --- | --- |
| `organization` | Departments, members, and identity bindings |
| `permissions` | Roles and data scopes for members, staff, and admins |
| `reviewWorkflow` | Reserved workflow component for review processes |
| `tags` | Extensible tagging for contacts and activities |
| `inbox` | In-app notifications for matches, reviews, and messages |
| `credits` | Points ledger for participation rewards and redemption |

## Install dependencies

```bash
npm install
```

## Local development

1. Copy `.env.example` to `.env` and fill OIDC plus Arcubase URL values.
2. Start the backend: `npm run dev:backend`
3. Seed demo data: `npx arcubase run --dev demo:seed`
4. Start the frontend: `npm run dev`

Demo identities after seeding:

- `demo|linqihang` platform admin
- `demo|zhouwanqing` staff
- `demo|chenjiahe` / `demo|zhaowenshu` / `demo|hanzhiqiu` members

## Scripts

- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm run build:backend`

## Product scope

- Real-name verification gate before core modules
- Supply, demand, and enterprise listings with review, urgency, pinning, favorites, and matching
- Member directory, electronic cards, contact tags, and direct messages
- Help requests with optional anonymity and mutual thanks
- Member-published activities with registration review, feed interactions, and reminders via inbox
- Points, badges, redemption, assistant sub-accounts, news, banners, and admin analytics
