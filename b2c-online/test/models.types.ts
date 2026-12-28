import type {
  Product,
  ProductVariant,
  Customer,
  Address,
  Order,
  OrderLine,
  OrderAmountItem,
} from "@arcubase-packages/ecommerce-shared"
import type { Doc, Id } from "../arcubase/_generated/dataModel.js"

// Schema changes must keep every reusable model field compatible in both directions.
type Compatible<Model, Row extends Model> = Model extends Pick<Row, keyof Model> ? true : false
type Expect<T extends true> = T
type Models = [
  Expect<
    Compatible<Product<Id<"products">, Id<"_storage">, Id<"sharedContents">>, Doc<"products">>
  >,
  Expect<
    Compatible<ProductVariant<Id<"productVariants">, Id<"locations">>, Doc<"productVariants">>
  >,
  Expect<Compatible<Customer, Doc<"customers">>>,
  Expect<Compatible<Address, Doc<"customerAddresses">["address"]>>,
  Expect<Compatible<Order, Doc<"orders">>>,
  Expect<Compatible<OrderLine<Id<"productVariants">, Id<"locations">>, Doc<"orderLines">>>,
  Expect<Compatible<OrderAmountItem, Doc<"orderAmountItems">>>,
]
import type {
  ProductCategory,
  MerchantTerms,
  SharedContent,
} from "@arcubase-packages/ecommerce-shared"
type CatalogCoverage = [
  Expect<Compatible<ProductCategory, Doc<"productCategories">>>,
  Expect<Compatible<SharedContent, Doc<"sharedContents">>>,
  Expect<
    Compatible<
      MerchantTerms<Id<"customers">, Id<"locations">>,
      NonNullable<Doc<"productVariants">["privateTerms"]>
    >
  >,
  Expect<"taxMinor" extends keyof Order ? true : false>,
  Expect<

      | "selection"
      | "bundle"
      | "weightGrams"
      | "requiresShipping"
      | "taxBps"
      | "hsCode"
      | "origin"
      | "days" extends keyof OrderLine
      ? true
      : false
  >,
]
