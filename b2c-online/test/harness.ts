import assert from "node:assert/strict"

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
function makeDb(instance: string, store: Store, after: (event: Write) => void) {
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
          const keys =
            instance === "root"
              ? (schema.tables[table as TableName].indexes as Record<string, readonly string[]>)[
                  name
                ]
              : undefined
          if (instance === "root") assert.ok(keys, table + "." + name)
          let position = 0
          const builder = {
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

export function createTestEnv() {
  const store: Store = new Map()
  const db = makeDb("root", store, () => {})
  function rows<T extends TableName>(table: T) {
    return structuredClone(store.get(table) ?? []) as Doc<T>[]
  }
  let tail = Promise.resolve()
  function call(actor: string | null, operation: string, args: Data = {}) {
    const run = tail.then(async () => {
      const [module, method] = operation.split(".")
      assert.match(module, /^[a-zA-Z]+$/)
      const modules: Record<string, () => Promise<Record<string, any>>> = {
        admin: () => import("../arcubase/admin.js"),
        storefront: () => import("../arcubase/storefront.js"),
        service: () => import("../arcubase/service.js"),
        payments: () => import("../arcubase/payments.js"),
      }
      assert(Object.hasOwn(modules, module))
      const fn = (await modules[module]())[method]
      assert.ok(fn?.isPublic, operation)
      const identity =
        actor && actor !== "admin"
          ? { tokenIdentifier: actor, subject: actor, issuer: "demo" }
          : null
      const ctx = {
        db,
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
      const before = structuredClone(store)
      try {
        const invoke = fn.isQuery ? fn.invokeQuery : fn.invokeMutation
        return structuredClone(await invoke(() => ctx, structuredClone(args)))
      } catch (error) {
        store.clear()
        for (const [key, items] of before) store.set(key, items)
        throw error
      }
    })
    tail = run.then(
      () => {},
      () => {},
    )
    return run
  }
  return { db, call, rows }
}
