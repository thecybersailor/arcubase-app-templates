import assert from "node:assert/strict"

import { createRequire } from "node:module"
import { pathToFileURL } from "node:url"
import { getFunctionAddress } from "arcubase/server"
import { compareValues, type Value } from "arcubase/values"
import schema from "../arcubase/schema.js"
import type { Doc, TableName } from "../arcubase/_generated/dataModel.js"

type Data = Record<string, unknown>
type Row = Data & { _id: string; _creationTime: number }
type Store = Map<string, Row[]>
type Write = {
  instance: string
  table: string
  op: "insert" | "patch" | "replace" | "delete"
  row: Row
}
function makeDb(
  instance: string,
  store: Store,
  after: (event: Write) => void,
  tables: Record<string, { indexes: unknown }> = schema.tables,
) {
  let seq = 0
  function rows(table: string) {
    if (instance === "root")
      assert.ok(Object.hasOwn(schema.tables, table), "Unknown retail table: " + table)
    return store.get(table) ?? []
  }
  return {
    async normalizeId(table: string, id: string) {
      return id.startsWith(table + "_") ? id : null
    },
    async insert(table: string, doc: Data) {
      const list = rows(table)
      const row = {
        ...structuredClone(doc),
        ...(table === "orders" && !doc.number
          ? { number: "SO" + String(seq + 1).padStart(8, "0") }
          : {}),
        _id: table + "_" + ++seq,
        _creationTime: seq,
      }
      list.push(row)
      store.set(table, list)
      after({ instance, table, op: "insert", row })
      return row._id
    },
    async insertMany(table: string, docs: Data[]) {
      const ids: string[] = []
      for (const doc of docs) ids.push(await this.insert(table, doc))
      return ids
    },
    async get(table: string, id: string) {
      return structuredClone(rows(table).find((r) => r._id === id) ?? null)
    },
    async getMany(table: string, ids: string[]) {
      return Promise.all(ids.map((id) => this.get(table, id)))
    },
    async patch(table: string, id: string, changes: Data) {
      const row = rows(table).find((r) => r._id === id)
      assert.ok(row, "Missing doc " + id)
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) delete row[key]
        else row[key] = structuredClone(value)
      }
      after({ instance, table, op: "patch", row })
    },
    async replace(table: string, id: string, doc: Data) {
      const list = rows(table)
      const index = list.findIndex((r) => r._id === id)
      assert.ok(index >= 0, "Missing doc " + id)
      const row = {
        ...structuredClone(doc),
        _id: id,
        _creationTime: list[index]._creationTime,
      }
      list[index] = row
      after({ instance, table, op: "replace", row })
    },
    async delete(table: string, id: string) {
      const list = rows(table)
      const i = list.findIndex((r) => r._id === id)
      if (i >= 0) after({ instance, table, op: "delete", row: list.splice(i, 1)[0] })
    },
    query(table: string) {
      let result = structuredClone(rows(table))
      const chain = {
        withIndex(name: string, build?: (q: unknown) => unknown) {
          const keys = (tables[table].indexes as Record<string, readonly string[]>)[name]
          assert.ok(keys, table + "." + name)
          let position = 0
          const builder = {
            gte(key: string, value: Value) {
              result = result.filter((r) => compareValues(r[key] as Value, value) >= 0)
              return builder
            },
            lte(key: string, value: Value) {
              result = result.filter((r) => compareValues(r[key] as Value, value) <= 0)
              return builder
            },
            gt(key: string, value: Value) {
              result = result.filter((r) => compareValues(r[key] as Value, value) > 0)
              return builder
            },
            lt(key: string, value: Value) {
              result = result.filter((r) => compareValues(r[key] as Value, value) < 0)
              return builder
            },
            eq(key: string, value: unknown) {
              if (keys) assert.equal(key, keys[position++], table + "." + name)
              result = result.filter((r) => r[key] === value)
              return builder
            },
          }
          build?.(builder)
          for (const key of [...(keys ?? [])].reverse())
            result.sort((a, b) => compareValues(a[key] as Value, b[key] as Value))
          return chain
        },
        order(dir: string) {
          if (dir === "desc") result.reverse()
          return chain
        },
        filter(predicate: (q: unknown) => boolean) {
          result = result.filter((r) =>
            predicate({
              field: (k: string) => r[k],
              in: (v: unknown, vs: unknown[]) => vs.includes(v),
            }),
          )
          return chain
        },
        async take(n: number) {
          return result.slice(0, n)
        },
        async collect() {
          return result
        },
        async first() {
          return result[0] ?? null
        },
        async unique() {
          assert.ok(result.length <= 1, "Non-unique " + table)
          return result[0] ?? null
        },
      }
      return chain
    },
  }
}

const packages = {
  idempotency: "idempotency",
  credits: "credits",
  tags: "tags",
  auditlog: "auditlog",
  batches: "batch-tasks",
  inbox: "inbox",
  keys: "api-keys",
  incoming: "webhook-receiver",
  outgoing: "webhook-sender",
  mail: "email-sender",
  workers: "workpool",
} as const
type Instance = keyof typeof packages
export function createTestEnv(env: Record<string, string> = {}) {
  const store: Store = new Map()
  const stores = new Map<string, Store>([["root", store]])
  let fault: ((event: Write) => boolean) | undefined
  function after(event: Write) {
    if (fault?.(event)) {
      fault = undefined
      throw new Error("Injected failure: " + event.instance + "." + event.table)
    }
  }
  const db = makeDb("root", store, after)
  const children = new Map<string, ReturnType<typeof makeDb>>()
  function component(instance: Instance, table: string) {
    return structuredClone(stores.get(instance)?.get(table) ?? [])
  }
  function failNext(instance: Instance, table: string, op: Write["op"]) {
    fault = (event) => event.instance === instance && event.table === table && event.op === op
  }
  async function transaction<T>(run: () => Promise<T>) {
    const before = structuredClone(stores)
    try {
      return await run()
    } catch (error) {
      for (const [instance, entries] of stores) {
        entries.clear()
        for (const [table, rows] of before.get(instance) ?? []) entries.set(table, rows)
      }
      throw error
    }
  }
  function rows<T extends TableName>(table: T) {
    return structuredClone(store.get(table) ?? []) as Doc<T>[]
  }
  type Kind = "Query" | "Mutation" | "Action"
  type Actor = string | null
  const dispatch = (kind: Kind, actor: Actor) => async (ref: unknown, args: Data) => {
    const { name, reference } = getFunctionAddress(ref)
    if (name) return invoke(actor, name.replace(":", "."), args, "nested", kind)
    assert.ok(reference)
    const [, instance, method] =
      /^_reference\/childComponent\/(\w+)\/api\/(\w+)$/.exec(reference) ?? []
    assert.ok(Object.hasOwn(packages, instance), reference)
    const config = createRequire(import.meta.url).resolve(
      "@arcubase-packages/" + packages[instance as Instance] + "/arcubase.config.js",
    )
    const entry = (name: string) => new URL("./" + name + ".js", pathToFileURL(config)).href
    if (instance !== "mail" && !children.has(instance)) {
      const schema = (await import(/* @vite-ignore */ entry("schema"))).default
      const data: Store = new Map()
      stores.set(instance, data)
      children.set(instance, makeDb(instance, data, after, schema.tables))
    }
    const fn = (await import(/* @vite-ignore */ entry("api")))[method]
    assert.ok(fn?.isPublic && fn["is" + kind], reference)
    const ctx = {
      db: children.get(instance),
      env: instance === "incoming" ? { WEBHOOK_SECRET: env.TRACKING_WEBHOOK_SECRET } : env,
    }
    return structuredClone(await fn["invoke" + kind](() => ctx, structuredClone(args)))
  }
  async function invoke(
    actor: Actor,
    operation: string,
    args: Data,
    visibility: "public" | "internal" | "nested",
    kind?: Kind,
  ): Promise<any> {
    const [module, method] = operation.split(".")
    const modules: Record<string, () => Promise<Record<string, any>>> = {
      care: () => import("../arcubase/care.js"),
      benefits: () => import("../arcubase/benefits.js"),
      orders: () => import("../arcubase/orders.js"),
      experience: () => import("../arcubase/experience.js"),
      labels: () => import("../arcubase/labels.js"),
      notifications: () => import("../arcubase/notifications.js"),
      mail: () => import("../arcubase/mail.js"),
      imports: () => import("../arcubase/imports.js"),
      tracking: () => import("../arcubase/tracking.js"),
      admin: () => import("../arcubase/admin.js"),
      storefront: () => import("../arcubase/storefront.js"),
      service: () => import("../arcubase/service.js"),
      payments: () => import("../arcubase/payments.js"),
      integrations: () => import("../arcubase/integrations.js"),
    }
    assert(Object.hasOwn(modules, module))
    const fn = (await modules[module]())[method]
    assert.ok(
      fn && (visibility === "nested" || (visibility === "public" ? fn.isPublic : fn.isInternal)),
      operation,
    )
    const type = fn.isQuery ? "Query" : fn.isMutation ? "Mutation" : "Action"
    if (kind) assert.equal(type, kind)
    const identity =
      actor && actor !== "admin" ? { tokenIdentifier: actor, subject: actor, issuer: "demo" } : null
    const ctx = {
      db,
      env,
      runMutation: dispatch("Mutation", actor),
      runQuery: dispatch("Query", actor),
      runAction: dispatch("Action", actor),
      scheduler: {
        async runAfter() {
          return "scheduled"
        },
      },
      meta: {},
      auth: {
        getUserIdentity: async () => identity,
        identity: identity
          ? { mode: "user", actor }
          : { mode: "anonymous", actor: actor === "admin" ? "admin" : undefined },
      },
    }
    const run = async () =>
      structuredClone(await fn["invoke" + type](() => ctx, structuredClone(args)))
    return type === "Mutation" ? transaction(run) : run()
  }
  let tail = Promise.resolve()
  function call(actor: Actor, operation: string, args: Data = {}) {
    const run = tail.then(() => invoke(actor, operation, args, "public"))
    tail = run.then(
      () => {},
      () => {},
    )
    return run
  }
  const callInternal = (operation: string, args: Data = {}) =>
    invoke(null, operation, args, "internal")
  return {
    db,
    call,
    callInternal,
    rows,
    component,
    failNext,
    invokeComponent: dispatch("Mutation", null),
  }
}
