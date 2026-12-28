import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { useI18n } from "./i18n";
import { useEffect, useState } from "react";
import { api } from "../arcubase/_generated/api";
import {
  goBack,
  orderHref,
  productHref,
  useUnsavedChanges,
} from "./navigation";
import {
  Action,
  Badge,
  DetailHeader,
  minor,
  Photo,
  type Context,
  type Doc,
} from "./ui";

type Page = "Collections" | "Discounts";
type ProductId = Doc<"products">["_id"];

export function CatalogPage(ctx: Context & { page: Page; id: string }) {
  const { t, date } = useI18n();
  const { page, id, data, money } = ctx;
  const collection =
    page === "Collections"
      ? data.collections.find((c) => c._id === id)
      : undefined;
  const discount =
    page === "Discounts" ? data.discounts.find((d) => d._id === id) : undefined;
  if (data.role !== "manager" || (id !== "new" && !collection && !discount)) {
    return (
      <div className="detail-page">
        <DetailHeader parent={page} title={t("Unavailable")} />
        <h1>
          {t(
            page === "Collections"
              ? "Collection unavailable"
              : "Discount unavailable",
          )}
        </h1>
        <a href={"#" + page}>
          {t(page === "Collections" ? "View collections" : "View discounts")}
        </a>
      </div>
    );
  }
  const title =
    collection?.title ??
    discount?.code ??
    t(page === "Collections" ? "Create collection" : "Create discount");
  const members = collection
    ? data.collectionProducts
        .filter((cp) => cp.collectionId === id)
        .sort((a, b) => Number(a.position - b.position))
        .flatMap((cp) => data.products.filter((p) => p._id === cp.productId))
    : [];
  const orders = discount
    ? data.orders
        .filter((o) => o.discountId === id)
        .sort((a, b) => b.placedAt - a.placedAt)
    : [];
  return (
    <div className="detail-page catalog-page">
      <DetailHeader parent={page} title={title} />
      <div className="detail-grid">
        <div className="detail-main">
          <h1>{title}</h1>
          {collection ? (
            <Card className="card">
              <h2>
                {t("Collection items")} · {members.length}
              </h2>
              {!members.length && <p>{t("No products in this collection")}</p>}
              <div className="gallery">
                {members.map((p) => (
                  <a key={p._id} href={productHref(p._id)}>
                    <Photo product={p} />
                    {p.title}
                  </a>
                ))}
              </div>
            </Card>
          ) : discount ? (
            <>
              <Card className="card catalog-rule">
                <h2>{t("Discount value")}</h2>
                <span>
                  {discount.rule.kind === "percentage"
                    ? t("Percentage")
                    : t("Fixed amount")}
                </span>
                <strong>
                  {discount.rule.kind === "percentage"
                    ? Number(discount.rule.basisPoints) / 100 + "%"
                    : money(discount.rule.amountMinor)}
                </strong>
              </Card>
              <Card className="card">
                <h2>
                  {t("Orders")} · {orders.length}
                </h2>
                {!orders.length && <p>{t("No orders have used this code.")}</p>}
                {orders.map((o) => (
                  <a
                    key={o._id}
                    className="catalog-order"
                    href={orderHref(o._id)}
                  >
                    <strong>{o.number}</strong>
                    <small>{date(o.placedAt)}</small>
                    <span>{money(o.totalMinor)}</span>
                  </a>
                ))}
              </Card>
            </>
          ) : null}
        </div>
        {collection || discount ? (
          <aside className="detail-aside">
            <div className="catalog-summary">
              <h2>{t("Status")}</h2>
              <Badge
                label={
                  discount
                    ? t(discount.active ? "Enabled" : "Disabled")
                    : undefined
                }
                text={
                  collection
                    ? collection.published
                      ? "published"
                      : "draft"
                    : discount?.active
                      ? "active"
                      : "inactive"
                }
              />
            </div>
            <div className="catalog-summary">
              <h2>{collection ? t("Products") : t("Orders")}</h2>
              {collection ? members.length : orders.length}
            </div>
          </aside>
        ) : null}
      </div>
      {id === "new" && <CreatePage {...ctx} key={page} />}
    </div>
  );
}

function CreatePage({ page, data, run, money }: Context & { page: Page }) {
  const { t } = useI18n();
  const collection = page === "Collections";
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [ids, setIds] = useState<ProductId[]>([]);
  const [kind, setKind] = useState("percentage");
  const [amount, setAmount] = useState("");
  const [saved, setSaved] = useState(false);
  const percentage = kind === "percentage";
  const dirty = !!(name || ids.length || amount || !percentage);
  useUnsavedChanges(dirty && !saved);
  useEffect(() => {
    if (saved) goBack(page);
  }, [saved, page]);
  const search = query.trim().toLowerCase();
  const products = data.products.filter(
    (p) =>
      p.title.toLowerCase().includes(search) ||
      data.productVariants.some(
        (v) => v.productId === p._id && v.sku.toLowerCase().includes(search),
      ),
  );
  const preview = /^\d+(\.\d{1,2})?$/.test(amount)
    ? percentage
      ? amount + "%"
      : money(minor(amount))
    : t("No value yet");
  return (
    <Action
      label={collection ? "Create collection" : "Create discount"}
      submit={async (v) => {
        if (collection)
          await run(api.admin.createCollection, {
            title: v("title"),
            productIds: data.products
              .filter((p) => ids.includes(p._id))
              .map((p) => p._id),
          });
        else
          await run(api.admin.createDiscount, {
            code: v("code"),
            rule: percentage
              ? { kind: "percentage", basisPoints: minor(v("amount")) }
              : { kind: "fixed", amountMinor: minor(v("amount")) },
          });
        setSaved(true);
      }}
    >
      <div className="detail-grid">
        <div className="detail-main">
          <Card className="card">
            <Field>
              <FieldLabel htmlFor="catalog-name">
                {collection ? t("Title") : t("Discount code")}
              </FieldLabel>
              <Input
                id="catalog-name"
                required
                name={collection ? "title" : "code"}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          </Card>
          {collection ? (
            <Card className="card catalog-picker">
              <h2>
                {t("Collection items")} · {ids.length}
              </h2>
              <Input
                type="search"
                placeholder={t("Search by product title or SKU")}
                aria-label={t("Search products")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {!products.length && (
                <p>
                  {query ? t("No matching products") : t("No products yet")}
                </p>
              )}
              {products.map((p) => (
                <Field orientation="horizontal" className="check" key={p._id}>
                  <Checkbox
                    id={`collection-product-${p._id}`}
                    name={p._id}
                    checked={ids.includes(p._id)}
                    onCheckedChange={(checked) =>
                      setIds(
                        checked === true
                          ? [...ids, p._id]
                          : ids.filter((id) => id !== p._id),
                      )
                    }
                  />
                  <FieldLabel htmlFor={`collection-product-${p._id}`}>
                    <Photo product={p} />
                    {p.title}
                  </FieldLabel>
                </Field>
              ))}
            </Card>
          ) : (
            <Card className="card catalog-rule">
              <h2>{t("Discount value")}</h2>
              <div className="pair">
                <Field>
                  <FieldLabel htmlFor="discount-type">{t("Type")}</FieldLabel>
                  <NativeSelect
                    id="discount-type"
                    aria-label={t("Type")}
                    value={kind}
                    onChange={(e) => setKind(e.target.value)}
                  >
                    <NativeSelectOption value="percentage">
                      {t("Percentage")}
                    </NativeSelectOption>
                    <NativeSelectOption value="fixed">
                      {t("Fixed amount")}
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field>
                  <FieldLabel htmlFor="discount-amount">
                    {percentage ? t("Percentage (%)") : t("Amount")}
                  </FieldLabel>
                  <Input
                    id="discount-amount"
                    name="amount"
                    required
                    type="number"
                    min="0.01"
                    max={percentage ? 100 : undefined}
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </Field>
              </div>
            </Card>
          )}
        </div>
        <aside className="detail-aside">
          <div className="catalog-summary">
            <h2>
              {collection
                ? name.trim() || t("Untitled collection")
                : name.trim().toUpperCase() || t("No discount code yet")}
            </h2>
            <small>
              {collection
                ? t("Published on creation")
                : t("Active on creation")}
            </small>
          </div>
          <div className="catalog-summary">
            <h2>
              {collection
                ? t("Selected products")
                : percentage
                  ? t("Percentage")
                  : t("Fixed amount")}
            </h2>
            <strong>{collection ? ids.length : preview}</strong>
          </div>
        </aside>
      </div>
    </Action>
  );
}
