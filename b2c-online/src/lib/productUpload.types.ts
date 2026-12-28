import type { UploadTarget } from "arcubase/browser";
import type { FunctionReference } from "arcubase/server";
import type { Id } from "../../arcubase/_generated/dataModel";
import type { api } from "../../arcubase/_generated/api";
import type { Context } from "../ui";

type Result<M extends FunctionReference<"mutation">> = Awaited<
  ReturnType<typeof run<M>>
>;
declare const run: Context["run"];
type Expect<T extends true> = T;
type MediaResults = [
  Expect<
    Result<typeof api.admin.prepareMedia> extends UploadTarget ? true : false
  >,
  Expect<Result<typeof api.admin.uploadedMedia> extends string ? true : false>,
  Expect<
    Result<typeof api.admin.saveProduct>["productId"] extends Id<"products">
      ? true
      : false
  >,
  Expect<
    "storageId" extends keyof Result<typeof api.admin.saveProduct>
      ? false
      : true
  >,
];
