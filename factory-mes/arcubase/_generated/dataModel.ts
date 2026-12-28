import type schema from "../schema"
export type DataModel = import("arcubase/server").DataModelFromSchemaDefinition<typeof schema>
export type TableName = keyof DataModel & string
export type TableNames = TableName
export type Id<T extends TableName | "_storage" | "_scheduled_functions"> = import("arcubase/values").GenericId<T>
export type Doc<T extends TableName> = import("arcubase/server").Doc<DataModel, T>
