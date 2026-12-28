import { ArrowUp, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  decimal,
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
      <h1>{title}</h1>
      <CatalogEditor
        {...ctx}
        key={page + id}
        existingCollection={collection}
        discount={discount}
        members={members.map((p) => p._id)}
      />
      {discount && (
        <Card className="card">
          <h2>
            {t("Orders")} · {orders.length}
          </h2>
          {!orders.length && <p>{t("No orders have used this code.")}</p>}
          {orders.map((o) => (
            <a key={o._id} className="catalog-order" href={orderHref(o._id)}>
              <strong>{o.number}</strong>
              <small>{date(o.placedAt)}</small>
              <span>{money(o.totalMinor, o.currency)}</span>
            </a>
          ))}
        </Card>
      )}
    </div>
  );
}

function CatalogEditor({
  page,
  data,
  run,
  money,
  existingCollection,
  discount,
  members,
}: Context & {
  page: Page;
  existingCollection?: Doc<"collections">;
  discount?: Doc<"discounts">;
  members: ProductId[];
}) {
  const { t } = useI18n();
  const collection = page === "Collections";
  const initialName = existingCollection?.title ?? discount?.code ?? "";
  const rule = discount?.rule;
  const initialAmount = rule
    ? decimal(rule.kind === "percentage" ? rule.basisPoints : rule.amountMinor)
    : "";
  const initialEnabled =
    existingCollection?.published ?? discount?.active ?? true;
  const [name, setName] = useState(initialName);
  const [query, setQuery] = useState("");
  const [ids, setIds] = useState<ProductId[]>(members);
  const [kind, setKind] = useState<string>(rule?.kind ?? "percentage");
  const [amount, setAmount] = useState(initialAmount);
  const [enabled, setEnabled] = useState(initialEnabled);
  const [saved, setSaved] = useState(false);
  const percentage = kind === "percentage";
  const dirty =
    name !== initialName ||
    enabled !== initialEnabled ||
    amount !== initialAmount ||
    kind !== (rule?.kind ?? "percentage") ||
    ids.length !== members.length ||
    ids.some((id, i) => id !== members[i]);
  function move(index: number, step: number) {
    const next = [...ids];
    next.splice(index + step, 0, ...next.splice(index, 1));
    setIds(next);
  }
  useUnsavedChanges(dirty && !saved);
  useEffect(() => {
    if (saved) goBack(page);
  }, [saved, page]);
  const search = query.trim().toLowerCase();
  const selected = new Map(ids.map((id, i) => [id, i]));
  const products = data.products
    .filter(
      (p) =>
        p.title.toLowerCase().includes(search) ||
        data.productVariants.some(
          (v) => v.productId === p._id && v.sku.toLowerCase().includes(search),
        ),
    )
    .sort(
      (a, b) =>
        (selected.get(a._id) ?? ids.length) -
        (selected.get(b._id) ?? ids.length),
    );
  const preview = /^\d+(\.\d{1,2})?$/.test(amount)
    ? percentage
      ? amount + "%"
      : money(minor(amount))
    : t("No value yet");
  return (
    <Action
      label={
        existingCollection
          ? "Save collection"
          : discount
            ? "Save discount"
            : collection
              ? "Create collection"
              : "Create discount"
      }
      submit={async (v) => {
        if (collection) {
          const fields = { title: v("title"), productIds: ids };
          if (existingCollection)
            await run(api.admin.updateCollection, {
              ...fields,
              collectionId: existingCollection._id,
              published: enabled,
            });
          else await run(api.admin.createCollection, fields);
        } else {
          const rule: Doc<"discounts">["rule"] = percentage
            ? { kind: "percentage", basisPoints: minor(v("amount")) }
            : { kind: "fixed", amountMinor: minor(v("amount")) };
          if (discount)
            await run(api.admin.updateDiscount, {
              discountId: discount._id,
              rule,
              active: enabled,
            });
          else await run(api.admin.createDiscount, { code: v("code"), rule });
        }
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
                readOnly={!!discount}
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
              {products.map((p) => {
                const index = selected.get(p._id);
                return (
                  <Field orientation="horizontal" className="check" key={p._id}>
                    <Checkbox
                      id={`collection-product-${p._id}`}
                      name={p._id}
                      checked={index !== undefined}
                      onCheckedChange={(checked) =>
                        setIds(
                          checked === true
                            ? [...ids, p._id]
                            : ids.filter((id) => id !== p._id),
                        )
                      }
                    />
                    <a
                      href={productHref(p._id)}
                      aria-label={t("View product: {title}", {
                        title: p.title,
                      })}
                    >
                      <Photo product={p} />
                    </a>
                    <FieldLabel
                      className="flex-1"
                      htmlFor={`collection-product-${p._id}`}
                    >
                      {p.title}
                    </FieldLabel>
                    {index !== undefined &&
                      [-1, 1].map((step) => (
                        <Button
                          key={step}
                          variant="outline"
                          size="icon-sm"
                          aria-label={t(step === 1 ? "Move down" : "Move up")}
                          type="button"
                          disabled={
                            !!search ||
                            index + step < 0 ||
                            index + step >= ids.length
                          }
                          onClick={() => move(index, step)}
                        >
                          {step === 1 ? <ArrowDown /> : <ArrowUp />}
                        </Button>
                      ))}
                  </Field>
                );
              })}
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
            {existingCollection || discount ? (
              <Field orientation="horizontal">
                <Checkbox
                  id="catalog-enabled"
                  checked={enabled}
                  onCheckedChange={(value) => setEnabled(value === true)}
                />
                <FieldLabel htmlFor="catalog-enabled">
                  {t(collection ? "Published" : "Enabled")}
                </FieldLabel>
              </Field>
            ) : (
              <small>
                {collection
                  ? t("Published on creation")
                  : t("Active on creation")}
              </small>
            )}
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
