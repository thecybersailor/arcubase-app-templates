import { getFunctionAddress } from "arcubase/server";
import assert from "node:assert/strict";
import schema from "../arcubase/schema.js";
import type { MutationCtx, QueryCtx } from "../arcubase/_generated/server.js";

export interface MockIdentity {
  tokenIdentifier: string;
  subject?: string;
  issuer?: string;
  name?: string;
  email?: string;
}

type Row = Record<string, unknown> & { _id: string; _creationTime: number };

function makeDb(store: Map<string, Row[]>, tables?: object) {
  let seq = 1;

  function tableRows(table: string): Row[] {
    if (tables) assert.ok(Object.hasOwn(tables, table), `Unknown chamber table: ${table}`);
    let list = store.get(table);
    if (!list) {
      list = [];
      store.set(table, list);
    }
    return list;
  }

  return {
    async insert(table: string, doc: Record<string, unknown>) {
      const _id = `${table}_${seq++}`;
      const row: Row = { ...structuredClone(doc), _id, _creationTime: Date.now() };
      tableRows(table).push(row);
      return _id;
    },
    async insertMany(table: string, docs: Record<string, unknown>[]) {
      return Promise.all(docs.map((doc) => this.insert(table, doc)));
    },
    async get(table: string, id: string) {
      const found = tableRows(table).find((r) => r._id === id);
      return found ? structuredClone(found) : null;
    },
    async getMany(table: string, ids: string[]) {
      const map = new Map(tableRows(table).map((r) => [r._id, r]));
      return ids.map((id) => {
        const r = map.get(id);
        return r ? structuredClone(r) : null;
      });
    },
    async patch(table: string, id: string, changes: Record<string, unknown>) {
      const row = tableRows(table).find((r) => r._id === id);
      if (!row) throw new Error(`Missing doc ${table}:${id}`);
      for (const [k, val] of Object.entries(changes)) {
        if (val === undefined) delete row[k];
        else row[k] = structuredClone(val);
      }
    },
    async delete(table: string, id: string) {
      const list = tableRows(table);
      const idx = list.findIndex((r) => r._id === id);
      if (idx >= 0) list.splice(idx, 1);
    },
    query(table: string) {
      let result = tableRows(table).map((r) => structuredClone(r));
      const chain = {
        filter(predicate: (q: {
          field(key: string): unknown;
          in(value: unknown, choices: unknown[]): boolean;
        }) => boolean) {
          result = result.filter((row) => predicate({
            field: (key) => row[key],
            in: (value, choices) => choices.includes(value),
          }));
          return chain;
        },
        withIndex(_name: string, build?: (q: unknown) => unknown) {
          if (build) {
            const builder = {
              eq(key: string, value: unknown) {
                result = result.filter((row) => row[key] === value);
                return builder;
              },
              gte(key: string, value: unknown) {
                result = result.filter((row) => row[key] !== undefined && (row[key] as number) >= (value as number));
                return builder;
              },
              gt(key: string, value: unknown) {
                result = result.filter((row) => row[key] !== undefined && (row[key] as number) > (value as number));
                return builder;
              },
              lte(key: string, value: unknown) {
                result = result.filter((row) => row[key] !== undefined && (row[key] as number) <= (value as number));
                return builder;
              },
              lt(key: string, value: unknown) {
                result = result.filter((row) => row[key] !== undefined && (row[key] as number) < (value as number));
                return builder;
              },
            };
            build(builder);
          }
          return chain;
        },
        order(_dir?: "asc" | "desc") {
          return chain;
        },
        async collect() {
          return result.map((r) => structuredClone(r));
        },
        async first() {
          return result[0] ? structuredClone(result[0]) : null;
        },
        async unique() {
          assert.ok(result.length <= 1, `Expected unique result in ${table}, got ${result.length}`);
          return result[0] ? structuredClone(result[0]) : null;
        },
      };
      return chain;
    },
  };
}

export function createTestEnv() {
  const stores: Map<string, Row[]>[] = [];
  function database(tables?: object) {
    const store = new Map<string, Row[]>();
    stores.push(store);
    return makeDb(store, tables);
  }
  const db = database(schema.tables);
  const instances = new Map(
    Object.entries({
      organization: "organization",
      permissions: "permissions",
      reviewWorkflow: "workflow",
      tags: "tags",
      inbox: "inbox",
      credits: "credits",
    }).map(([name, pkg]) => [name, { db: database(), pkg }]),
  );
  const calls: { instance: string; method: string; args: Record<string, unknown> }[] = [];

  function dispatch(kind: "Query" | "Mutation") {
    return async (ref: unknown, args: Record<string, unknown>) => {
      const { reference } = getFunctionAddress(ref);
      assert.ok(reference);
      const [, instance, method] = /^_reference\/childComponent\/(\w+)\/api\/(\w+)$/.exec(reference) ?? [];
      const target = instances.get(instance);
      assert.ok(target, reference);
      const config = import.meta.resolve(`@arcubase-packages/${target.pkg}/arcubase.config.js`);
      const api = await import(new URL("./api.js", config).href);
      const fn = api[method];
      assert.ok(fn?.isPublic && fn[`is${kind}`], reference);
      const input = structuredClone(args);
      for (const key of ["auth", "db", "meta"]) assert.ok(!(key in input));
      calls.push({ instance, method, args: input });
      return structuredClone(await fn[`invoke${kind}`](() => ({ db: target.db }), input));
    };
  }

  function ctxAs(identity: MockIdentity | null, options?: { dev?: boolean }): MutationCtx {
    return {
      db,
      runQuery: dispatch("Query"),
      runMutation: dispatch("Mutation"),
      meta: {},
      auth: {
        async getUserIdentity() {
          return identity;
        },
        identity: identity
          ? { mode: "user", actor: identity.tokenIdentifier }
          : { mode: "anonymous", actor: options?.dev ? "admin" : undefined },
      },
    } as unknown as MutationCtx;
  }

  async function call<A, R>(
    fn: { _handler?: (ctx: MutationCtx, args: A) => Promise<R> } | ((ctx: MutationCtx, args: A) => Promise<R>),
    ctx: QueryCtx | MutationCtx,
    args: A,
  ): Promise<R> {
    const handler = typeof fn === "function" ? fn : fn._handler;
    if (!handler) throw new Error("Function handler not found");
    const snapshot = structuredClone(stores);
    try {
      return await handler(ctx as MutationCtx, args);
    } catch (error) {
      for (const [index, store] of stores.entries()) {
        store.clear();
        for (const [table, rows] of snapshot[index]) store.set(table, rows);
      }
      throw error;
    }
  }

  return { ctxAs, call, db, calls };
}
