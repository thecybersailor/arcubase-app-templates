import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Field,
  FieldLabel,
  FieldSet,
  FieldError,
  FieldDescription,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "./i18n";
import { useEffect, useState } from "react";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Badge,
  decimal,
  DetailHeader,
  Disclosure,
  Neighbors,
  minor,
  type Context,
  type Doc,
} from "./ui";
import {
  productHref,
  replacePage,
  setParam,
  useUnsavedChanges,
} from "./navigation";

type Product = Doc<"products">;

function Unavailable() {
  const { t } = useI18n();
  return (
    <div className="detail-page">
      <DetailHeader parent="Products" title={t("Product unavailable")} />
      <h1>{t("Product unavailable")}</h1>
      <a href="#Products">{t("View products")}</a>
    </div>
  );
}

export function NewProduct(ctx: Context) {
  return ctx.data.role === "manager" ? <Editor {...ctx} /> : <Unavailable />;
}

export function ProductDetail(
  ctx: Context & { id: string; variantId?: string },
) {
  const product = ctx.data.products.find((p) => p._id === ctx.id);
  return product ? (
    <Editor key={product._id} {...ctx} product={product} />
  ) : (
    <Unavailable />
  );
}

function Editor({
  data,
  run,
  open,
  money,
  product,
  variantId,
}: Context & { product?: Product; variantId?: string }) {
  const { t, errorText } = useI18n();
  const manager = data.role === "manager";
  const variants = data.productVariants.filter(
    (v) => v.productId === product?._id,
  );
  const selected = variantId
    ? variants.find((v) => v._id === variantId)
    : variants[0];
  const locations = data.locations.filter((l) => l.active);
  const collections = data.collections.filter((c) =>
    data.collectionProducts.some(
      (cp) => cp.collectionId === c._id && cp.productId === product?._id,
    ),
  );
  const original = {
    title: product?.title ?? "",
    description: product?.description ?? "",
    image: product?.imageUrls[0] ?? "",
    status: product?.status ?? "active",
    sku: "",
    price: "",
    location: String(locations[0]?._id ?? ""),
    qty: "0",
    option: "",
    values: "",
    selected: "",
  };
  const [changes, setChanges] = useState<Partial<typeof original>>({});
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const [variantDirty, setVariantDirty] = useState(false);
  const form = { ...original, ...changes };
  const values = [
    ...new Set(
      form.values
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  const changedPrices = variants.filter(
    (v) =>
      prices[v._id] !== undefined && prices[v._id] !== decimal(v.priceMinor),
  );
  const dirty =
    changedPrices.length > 0 ||
    (Object.keys(changes) as (keyof typeof original)[]).some(
      (k) => form[k] !== original[k],
    );
  useUnsavedChanges(dirty || variantDirty);
  useEffect(() => {
    if (created) replacePage(productHref(created));
  }, [created]);
  function discard() {
    setChanges({});
    setPrices({});
    setError("");
  }
  function field(name: keyof typeof original) {
    return {
      name,
      value: form[name],
      onChange: (event: { target: { value: string } }) =>
        setChanges({ ...changes, [name]: event.target.value }),
    };
  }
  async function save() {
    if (busy || !dirty || !manager) return;
    setBusy(true);
    setError("");
    try {
      const title = form.title.trim();
      const description = form.description.trim();
      const image = form.image.trim();
      if (!title) throw Error("Enter a product title.");
      if (image && !/^(https?:\/\/|\/(?!\/))/i.test(image))
        throw Error(
          "Enter an HTTP or HTTPS image URL or a path starting with /.",
        );
      if (product) {
        await run(api.admin.updateProduct, {
          productId: product._id,
          ...(form.title !== original.title ? { title } : {}),
          ...(form.description !== original.description ? { description } : {}),
          ...(form.status !== original.status ? { status: form.status } : {}),
          ...(form.image !== original.image
            ? {
                imageUrls: [
                  ...(image ? [image] : []),
                  ...product.imageUrls.slice(1),
                ],
              }
            : {}),
          prices: changedPrices.map((v) => ({
            variantId: v._id,
            priceMinor: minor(prices[v._id].trim()),
          })),
        });
      } else {
        const name = form.option.trim();
        if (
          (name || values.length) &&
          (!name || !values.includes(form.selected))
        )
          throw Error("Enter an option name and select an initial variant.");
        const location = locations.find((l) => l._id === form.location);
        const result = (await run(api.admin.createProduct, {
          title,
          description,
          sku: form.sku.trim(),
          priceMinor: minor(form.price.trim()),
          ...(image ? { imageUrl: image } : {}),
          ...(location
            ? { locationId: location._id, onHand: BigInt(form.qty) }
            : {}),
          ...(name
            ? {
                options: [{ name, values }],
                selectedOptions: [{ name, value: form.selected }],
              }
            : {}),
        })) as { productId: string };
        setCreated(result.productId);
      }
      discard();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to save changes.",
      );
    } finally {
      setBusy(false);
    }
  }
  const heading = product?.title ?? t("Add product");
  return (
    <div className="detail-page product-page">
      <DetailHeader parent="Products" title={heading}>
        {product && (
          <Neighbors
            records={data.products}
            id={product._id}
            href={productHref}
            noun="product"
          />
        )}
      </DetailHeader>
      <h1 className="sr-only">{heading}</h1>
      <form
        id="product-editor"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {dirty && (
          <div className="save-bar">
            <span>{t("Unsaved changes")}</span>
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={discard}
            >
              {t("Discard")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? t("Saving…") : t("Save")}
            </Button>
            {error && <FieldError>{errorText(error)}</FieldError>}
          </div>
        )}
        <FieldSet disabled={busy} className="detail-grid">
          <div className="detail-main">
            <div className="product-media">
              {form.image && <img src={form.image} alt={form.title} />}
              {product?.imageUrls
                .slice(1)
                .map((src, i) => <img key={i} src={src} alt="" />)}
              {manager ? (
                <Field>
                  <FieldLabel htmlFor="product-image">
                    {t("Image URL")}
                  </FieldLabel>
                  <Input
                    id="product-image"
                    {...field("image")}
                    placeholder="https://…"
                  />
                </Field>
              ) : (
                !form.image && <small>{t("No product images")}</small>
              )}
            </div>
            {manager ? (
              <>
                <Field className="product-title">
                  <FieldLabel htmlFor="product-title">
                    {t("Product title")}
                  </FieldLabel>
                  <Input
                    id="product-title"
                    required
                    placeholder={t("Add product title")}
                    {...field("title")}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="product-description">
                    {t("Description")}
                  </FieldLabel>
                  <Textarea
                    id="product-description"
                    aria-label={t("Description")}
                    rows={6}
                    placeholder={t("Add a product description")}
                    {...field("description")}
                  />
                </Field>
              </>
            ) : (
              <p>{form.description || t("No description")}</p>
            )}
            {!product ? (
              <Card className="card product-fields">
                <Disclosure label={t("Product options")}>
                  <Field>
                    <FieldLabel htmlFor="product-option">
                      {t("Option name")}
                    </FieldLabel>
                    <Input
                      id="product-option"
                      {...field("option")}
                      placeholder={t("Finish")}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="product-values">
                      {t("Option values")}
                    </FieldLabel>
                    <Input
                      id="product-values"
                      {...field("values")}
                      placeholder={t("Oak, Walnut")}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="product-initial">
                      {t("Initial variant")}
                    </FieldLabel>
                    <NativeSelect
                      id="product-initial"
                      {...field("selected")}
                      aria-label={t("Initial variant")}
                    >
                      <NativeSelectOption value="">
                        {t("Choose a value")}
                      </NativeSelectOption>
                      {values.map((v) => (
                        <NativeSelectOption key={v} value={v}>
                          {v}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                </Disclosure>
                <div className="pair">
                  <Field>
                    <FieldLabel htmlFor="product-price">
                      {t("Price")}
                    </FieldLabel>
                    <Input
                      id="product-price"
                      required
                      {...field("price")}
                      inputMode="decimal"
                      placeholder="0.00"
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="product-sku">{t("SKU")}</FieldLabel>
                    <Input id="product-sku" required {...field("sku")} />
                  </Field>
                </div>
                {locations.length > 0 && (
                  <div className="pair">
                    <Field>
                      <FieldLabel htmlFor="product-location">
                        {t("Location")}
                      </FieldLabel>
                      <NativeSelect
                        id="product-location"
                        aria-label={t("Location")}
                        {...field("location")}
                      >
                        {locations.map((l) => (
                          <NativeSelectOption key={l._id} value={l._id}>
                            {l.name}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="product-qty">
                        {t("On hand")}
                      </FieldLabel>
                      <Input
                        id="product-qty"
                        type="number"
                        min="0"
                        required
                        {...field("qty")}
                      />
                    </Field>
                  </div>
                )}
              </Card>
            ) : (
              <Card className="card product-fields">
                <h2>{t("Variants")}</h2>
                {product.options.map((o) => (
                  <span key={o.name}>
                    {o.name} · {o.values.join(", ")}
                  </span>
                ))}
                <div className="variant-editor">
                  <div className="variant-list">
                    {variants.map((v) => {
                      const available = data.inventoryLevels
                        .filter(
                          (l) =>
                            l.variantId === v._id &&
                            locations.some((loc) => loc._id === l.locationId),
                        )
                        .reduce((sum, l) => sum + l.onHand - l.committed, 0n);
                      return (
                        <Button
                          variant="outline"
                          className="block h-auto w-full min-w-0 border-transparent px-2 text-left whitespace-normal shadow-none"
                          key={v._id}
                          type="button"
                          aria-pressed={selected === v}
                          onClick={() => setParam("variant", v._id)}
                        >
                          {v.selectedOptions
                            .map((o) => o.name + ": " + o.value)
                            .join(", ") || v.sku}
                          <small>
                            {manager && money(v.priceMinor) + " · "}
                            {t("{count} available", {
                              count: String(available),
                            })}
                          </small>
                        </Button>
                      );
                    })}
                  </div>
                  {selected ? (
                    <div className="variant-body">
                      <div>
                        <small>{t("SKU")}</small>
                        <strong>{selected.sku}</strong>
                      </div>
                      {manager && (
                        <Field>
                          <FieldLabel htmlFor="variant-price">
                            {t("Price")}
                          </FieldLabel>
                          <Input
                            id="variant-price"
                            required
                            name="price"
                            inputMode="decimal"
                            value={
                              prices[selected._id] ??
                              decimal(selected.priceMinor)
                            }
                            onChange={(e) =>
                              setPrices({
                                ...prices,
                                [selected._id]: e.target.value,
                              })
                            }
                          />
                        </Field>
                      )}
                      <h2>{t("Inventory")}</h2>
                      {!locations.length && (
                        <small>{t("No active locations")}</small>
                      )}
                      {locations.map((l) => {
                        const level = data.inventoryLevels.find(
                          (s) =>
                            s.locationId === l._id &&
                            s.variantId === selected._id,
                        );
                        const onHand = level?.onHand ?? 0n;
                        const committed = level?.committed ?? 0n;
                        return (
                          <div className="variant-stock" key={l._id}>
                            <div>
                              <strong>{l.name}</strong>
                              <small>
                                {t(
                                  "{available} available · {committed} committed · {onHand} on hand",
                                  {
                                    available: String(onHand - committed),
                                    committed: String(committed),
                                    onHand: String(onHand),
                                  },
                                )}
                              </small>
                            </div>
                            {manager && (
                              <Button
                                variant="outline"
                                type="button"
                                onClick={() =>
                                  open({
                                    view: "stock",
                                    id: JSON.stringify([selected._id, l._id]),
                                  })
                                }
                              >
                                {t("Adjust")}
                              </Button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p>{t("Variant unavailable")}</p>
                  )}
                </div>
              </Card>
            )}
          </div>
          <div className="detail-aside">
            <div className="product-fields">
              {manager && product ? (
                <Field>
                  <FieldLabel htmlFor="product-status">
                    {t("Status")}
                  </FieldLabel>
                  <NativeSelect
                    id="product-status"
                    aria-describedby="product-status-description"
                    aria-label={t("Status")}
                    {...field("status")}
                  >
                    <NativeSelectOption value="active">
                      {t("Active")}
                    </NativeSelectOption>
                    <NativeSelectOption value="draft">
                      {t("Draft")}
                    </NativeSelectOption>
                    <NativeSelectOption value="archived">
                      {t("Archived")}
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
              ) : (
                <div>
                  <Badge text={form.status} />
                </div>
              )}
              <FieldDescription
                id="product-status-description"
                className="text-xs"
              >
                {!product
                  ? t("New products are published to the online store.")
                  : form.status === "active"
                    ? t("Active variants appear in the online store.")
                    : t("Hidden from the online store.")}
              </FieldDescription>
            </div>
            {manager && (
              <div className="product-fields">
                <h2>{t("Collections")}</h2>
                {collections.length ? (
                  collections.map((c) => (
                    <a
                      href={"#Collections/" + encodeURIComponent(c._id)}
                      key={c._id}
                    >
                      {c.title}
                    </a>
                  ))
                ) : (
                  <small>{t("No collections")}</small>
                )}
              </div>
            )}
          </div>
        </FieldSet>
      </form>
      {manager && product && product.options.length > 0 && (
        <Disclosure
          label={t("Add variant")}
          className="product-add"
          onChange={(event) => {
            const control = event.target;
            if (
              !(
                control instanceof HTMLInputElement ||
                control instanceof HTMLSelectElement
              ) ||
              !control.form
            )
              return;
            const values = new FormData(control.form);
            setVariantDirty(
              Boolean(
                values.get("sku") ||
                  values.get("price") ||
                  product.options.some(
                    (option, i) => values.get("value" + i) !== option.values[0],
                  ),
              ),
            );
          }}
        >
          <Action
            label="Create variant"
            submit={async (v) => {
              const id = await run(api.admin.addVariant, {
                productId: product._id,
                sku: v("sku"),
                priceMinor: minor(v("price")),
                selectedOptions: product.options.map((o, i) => ({
                  name: o.name,
                  value: v("value" + i),
                })),
              });
              setVariantDirty(false);
              if (
                typeof id === "string" &&
                window.location.hash.split("?")[0] === productHref(product._id)
              )
                setParam("variant", id);
            }}
          >
            {product.options.map((o, i) => (
              <Field key={o.name}>
                <FieldLabel htmlFor={`variant-option-${i}`}>
                  {o.name}
                </FieldLabel>
                <NativeSelect
                  id={`variant-option-${i}`}
                  aria-label={o.name}
                  name={"value" + i}
                >
                  {o.values.map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {value}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            ))}
            <div className="pair">
              <Field>
                <FieldLabel htmlFor="new-variant-sku">
                  {t("Variant SKU")}
                </FieldLabel>
                <Input id="new-variant-sku" required name="sku" />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-variant-price">
                  {t("Variant price")}
                </FieldLabel>
                <Input
                  id="new-variant-price"
                  required
                  inputMode="decimal"
                  name="price"
                />
              </Field>
            </div>
          </Action>
        </Disclosure>
      )}
    </div>
  );
}
