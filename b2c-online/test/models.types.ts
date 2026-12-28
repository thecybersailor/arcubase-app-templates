import type {
  Product,
  ProductVariant,
  Customer,
  Address,
  Order,
  OrderLine,
  OrderAmountItem,
} from "@arcubase-packages/ecommerce-shared"
import type { Doc } from "../arcubase/_generated/dataModel.js"

// Schema changes must keep every reusable model field compatible in both directions.
type Compatible<Model, Row extends Model> = Model extends Pick<Row, keyof Model> ? true : false
type Expect<T extends true> = T
type Models = [
  Expect<Compatible<Product, Doc<"products">>>,
  Expect<Compatible<ProductVariant, Doc<"productVariants">>>,
  Expect<Compatible<Customer, Doc<"customers">>>,
  Expect<Compatible<Address, Doc<"customerAddresses">["address"]>>,
  Expect<Compatible<Order, Doc<"orders">>>,
  Expect<Compatible<OrderLine, Doc<"orderLines">>>,
  Expect<Compatible<OrderAmountItem, Doc<"orderAmountItems">>>,
]
