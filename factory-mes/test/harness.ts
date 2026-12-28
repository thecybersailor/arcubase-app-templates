import assert from "node:assert/strict";
import { getFunctionAddress } from "arcubase/server";
import { compareValues, type Value } from "arcubase/values";
import schema from "../arcubase/schema.js";
import type { Doc, TableName } from "../arcubase/_generated/dataModel.js";

type Data = Record<string, unknown>;
type Row = Data & { _id: string; _creationTime: number };
type Store = Map<string, Row[]>;
type Write = {
  instance: string;
  table: string;
  op: "insert" | "patch" | "replace" | "delete";
  row: Row;
};
const packages = {
  organization: "organization",
  permissions: "permissions",
  planApproval: "workflow",
  reportApproval: "workflow",
  inbox: "inbox",
  idempotency: "idempotency",
  auditlog: "auditlog",
};
type Component = keyof typeof packages;
export type Identity = {
  tokenIdentifier: string;
  subject?: string;
  issuer?: string;
  name?: string;
  email?: string;
};
export type Actor = string | Identity | null;
function makeDb(instance: string, store: Store, after: (event: Write) => void) {
  let seq = 0;
  function rows(table: string) {
    if (instance === "root")
      assert.ok(
        Object.hasOwn(schema.tables, table),
        "Unknown MES table: " + table,
      );
    return store.get(table) ?? [];
  }
  return {
    async normalizeId(table: string, id: string) {
      return id.startsWith(table + "_") ? id : null;
    },
    async insert(table: string, doc: Data) {
      const list = rows(table);
      const row = {
        ...structuredClone(doc),
        _id: table + "_" + ++seq,
        _creationTime: seq,
      };
      list.push(row);
      store.set(table, list);
      after({ instance, table, op: "insert", row });
      return row._id;
    },
    async insertMany(table: string, docs: Data[]) {
      const ids: string[] = [];
      for (const doc of docs) ids.push(await this.insert(table, doc));
      return ids;
    },
    async get(table: string, id: string) {
      return structuredClone(rows(table).find((r) => r._id === id) ?? null);
    },
    async getMany(table: string, ids: string[]) {
      return Promise.all(ids.map((id) => this.get(table, id)));
    },
    async patch(table: string, id: string, changes: Data) {
      const row = rows(table).find((r) => r._id === id);
      assert.ok(row, "Missing doc " + id);
      for (const [key, value] of Object.entries(changes)) {
        if (value === undefined) delete row[key];
        else row[key] = structuredClone(value);
      }
      after({ instance, table, op: "patch", row });
    },
    async replace(table: string, id: string, doc: Data) {
      const list = rows(table);
      const index = list.findIndex((r) => r._id === id);
      assert.ok(index >= 0, "Missing doc " + id);
      const row = {
        ...structuredClone(doc),
        _id: id,
        _creationTime: list[index]._creationTime,
      };
      list[index] = row;
      after({ instance, table, op: "replace", row });
    },
    async delete(table: string, id: string) {
      const list = rows(table);
      const i = list.findIndex((r) => r._id === id);
      if (i >= 0)
        after({ instance, table, op: "delete", row: list.splice(i, 1)[0] });
    },
    query(table: string) {
      let result = structuredClone(rows(table));
      const chain = {
        withIndex(name: string, build?: (q: unknown) => unknown) {
          const keys =
            instance === "root"
              ? (
                  schema.tables[table as TableName].indexes as Record<
                    string,
                    readonly string[]
                  >
                )[name]
              : undefined;
          if (instance === "root") assert.ok(keys, table + "." + name);
          let position = 0;
          const builder = {
            eq(key: string, value: unknown) {
              if (keys) assert.equal(key, keys[position++], table + "." + name);
              result = result.filter((r) => r[key] === value);
              return builder;
            },
          };
          build?.(builder);
          for (const key of [...(keys ?? [])].reverse())
            result.sort((a, b) =>
              compareValues(a[key] as Value, b[key] as Value),
            );
          return chain;
        },
        order(dir: string) {
          if (dir === "desc") result.reverse();
          return chain;
        },
        filter(predicate: (q: unknown) => boolean) {
          result = result.filter((r) =>
            predicate({
              field: (k: string) => r[k],
              in: (v: unknown, vs: unknown[]) => vs.includes(v),
            }),
          );
          return chain;
        },
        async collect() {
          return result;
        },
        async first() {
          return result[0] ?? null;
        },
        async unique() {
          assert.ok(result.length <= 1, "Non-unique " + table);
          return result[0] ?? null;
        },
      };
      return chain;
    },
  };
}

export async function endpoint(operation: string) {
  const [module, method] = operation.split(".");
  const fn = (await import("../arcubase/" + module + ".js"))[method];
  assert.ok(fn, operation);
  if (operation !== "demo.seed") assert.ok(fn.isPublic);
  assert.ok(
    [
      "mes.snapshot",
      "mes.messages",
      "mes.searchWorkOrders",
      "mes.myTasks",
    ].includes(operation)
      ? fn.isQuery
      : fn.isMutation,
    operation,
  );
  return fn;
}

export function createTestEnv() {
  const stores = new Map<string, Store>();
  let fault: ((e: Write) => boolean) | undefined;
  function database(name: string) {
    const store: Store = new Map();
    stores.set(name, store);
    return makeDb(name, store, (e) => {
      if (fault?.(e)) {
        fault = undefined;
        throw new Error("Injected failure: " + e.instance + "." + e.table);
      }
    });
  }
  const db = Object.freeze(database("root"));
  const instances = new Map(
    Object.entries(packages).map(([name, pkg]) => [
      name,
      { db: database(name), pkg },
    ]),
  );
  function component(instance: Component, table: string) {
    return structuredClone(stores.get(instance)!.get(table) ?? []);
  }
  function rows<T extends TableName>(table: T) {
    return structuredClone(stores.get("root")!.get(table) ?? []) as Doc<T>[];
  }
  function snapshot(includeAudit = true) {
    return structuredClone(
      new Map(
        [...stores].filter(([name]) => includeAudit || name !== "auditlog"),
      ),
    );
  }
  function dispatch(kind: "Query" | "Mutation") {
    return async (ref: unknown, args: Data) => {
      const { reference } = getFunctionAddress(ref);
      assert.ok(reference);
      const [, instance, method] =
        /^_reference\/childComponent\/(\w+)\/api\/(\w+)$/.exec(reference) ?? [];
      const target = instances.get(instance);
      assert.ok(target, reference);
      const config = import.meta.resolve(
        "@arcubase-packages/" + target.pkg + "/arcubase.config.js",
      );
      const fn = (await import(new URL("./api.js", config).href))[method];
      assert.ok(fn?.isPublic && fn["is" + kind], reference);
      for (const key of ["auth", "db", "meta"]) assert.ok(!(key in args));
      return structuredClone(
        await fn["invoke" + kind](
          () => ({ db: target.db }),
          structuredClone(args),
        ),
      );
    };
  }

  function restore(before: Map<string, Store>) {
    for (const [name, store] of stores) {
      store.clear();
      for (const [table, list] of before.get(name)!) store.set(table, list);
    }
  }

  let tail = Promise.resolve();
  function call(actor: Actor, operation: string, args: Data = {}) {
    const run = tail.then(async () => {
      const fn = await endpoint(operation);
      const identity =
        typeof actor === "string"
          ? actor === "console"
            ? null
            : {
                tokenIdentifier: "demo|" + actor,
                issuer: "demo",
                subject: actor,
              }
          : actor;
      const ctx = {
        db,
        runQuery: dispatch("Query"),
        async runMutation(ref: unknown, input: Data): Promise<unknown> {
          const { name } = getFunctionAddress(ref);
          if (!name) return dispatch("Mutation")(ref, input);
          const [module, method] = name.split(":");
          const child = (await import("../arcubase/" + module + ".js"))[method];
          assert.ok(child.isInternal && child.isMutation);
          const before = snapshot();
          try {
            return await child.invokeMutation(
              () => ctx,
              structuredClone(input),
            );
          } catch (e) {
            restore(before);
            throw e;
          }
        },
        meta: {},
        auth: {
          async getUserIdentity() {
            return identity;
          },
          identity: identity
            ? { mode: "user", actor: identity.tokenIdentifier }
            : {
                mode: "anonymous",
                actor: actor === "console" ? "admin" : undefined,
              },
        },
      };
      const before = snapshot();
      try {
        const invoke = fn.isQuery ? fn.invokeQuery : fn.invokeMutation;
        return structuredClone(await invoke(() => ctx, structuredClone(args)));
      } catch (error) {
        restore(before);
        throw error;
      }
    });
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  }
  return {
    db,
    call,
    rows,
    component,
    snapshot,
    componentDb: (name: Component) => instances.get(name)!.db,
    failAfter(predicate: (e: Write) => boolean) {
      fault = predicate;
    },
  };
}
