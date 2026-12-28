import type { DataModel } from "./dataModel"
import { bindFunctions } from "arcubase/server"
export const { query, mutation, action, internalQuery, internalMutation, internalAction } =
  bindFunctions<DataModel>()
export { httpActionGeneric as httpAction } from "arcubase/server"
// References are resolved by the deployment, never by the build host.
export const env: Readonly<Record<string,string>> = new Proxy(Object.create(null),{
  get(_,key) {
    if (typeof key !== "string" || !/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) throw Error("Invalid environment variable name")
    return "env:" + key
  }
})
export type QueryCtx = import("arcubase/server").QueryCtx<DataModel>
export type MutationCtx = import("arcubase/server").MutationCtx<DataModel>
export type ActionCtx = import("arcubase/server").ActionCtx<DataModel>
export type DatabaseReader = QueryCtx["db"]
export type DatabaseWriter = MutationCtx["db"]
