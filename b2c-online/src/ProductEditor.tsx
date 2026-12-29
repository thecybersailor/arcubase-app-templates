import { usePendingAction } from "./feedback";
import { TagEditor } from "./Tags";
import { publicMediaUrl } from "./lib/media";
import { availableAt, stockNote, unlimited } from "./inventory";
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
import { Check, Choice, Repeat, Text } from "./ProductFields";
import {
  Channels,
  CategoryFields,
  definitionRows,
  MediaFields,
  ProductContent,
  type Details,
  type DefinitionDraft,
} from "./ProductContent";
import {
  VariantFields,
  variantDraft,
  variantInput,
  type VariantDraft,
} from "./VariantFields";
import { missingCombinations, parseValues } from "./productMatrix";
import { useI18n } from "./i18n";
import { useEffect, useState } from "react";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Badge,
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

type Product = Context["data"]["products"][number];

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
  const records = data.productVariants
    .filter((v) => v.productId === product?._id)
    .sort((a, b) =>
      Number((a.rules?.position ?? 0n) - (b.rules?.position ?? 0n)),
    );
  const locations = data.locations.filter((l) => l.active);
  const initialDetails: Details = {
    ...product?.details,
    media:
      product?.details?.media ??
      product?.imageUrls.map((url) => ({ url, kind: "image", alt: "" })) ??
      [],
  };
  const initial = {
    title: product?.title ?? "",
    description: product?.description ?? "",
    handle: product?.handle ?? "",
    status: product?.status ?? "active",
    details: initialDetails,
    tags: product?.details?.tags ?? [],
    options: product
      ? product.options.map((o) => ({
          name: o.name,
          values: o.values.join(", "),
        }))
      : [{ name: "", values: "" }],
    variants: records.length ? records.map(variantDraft) : [variantDraft()],
    collectionIds: data.collectionProducts
      .filter((m) => m.productId === product?._id)
      .map((m) => m.collectionId),
  };
  const [draft, setDraft] = useState<typeof initial>();
  const [definitions, edit] = useState<DefinitionDraft[]>();
  const { busy, pending, begin, finish } = usePendingAction();
  const [error, setError] = useState("");
  const [created, setCreated] = useState("");
  const [variantDirty, setVariantDirty] = useState(false);
  const [matrix, showMatrix] = useState(false);
  const [focused, focus] = useState<number>();
  const form = draft ?? initial;
  const { details, variants } = form;
  const category = data.productCategories.find(
    (c) => c.path === details.category?.trim(),
  );
  const defs =
    definitions ??
    category?.definitions.map((d) => ({
      ...d,
      values: d.choices?.join(", ") ?? "",
    })) ??
    [];
  const dirty = !!draft || !!definitions;
  useUnsavedChanges(dirty || variantDirty || busy);
  useEffect(() => {
    if (created) replacePage(productHref(created));
  }, [created]);
  const index =
    focused ??
    (variantId ? variants.findIndex((v) => v.variantId === variantId) : 0);
  const selected = variants[index];
  const note = selected && manager && stockNote(selected);
  const options = form.options
    .map((o) => ({ name: o.name.trim(), values: parseValues(o.values) }))
    .filter((o) => o.name || o.values.length);
  const patch = (changes: Partial<typeof form>) =>
    setDraft({ ...form, ...changes });
  const update = (changes: Partial<Details>) =>
    patch({ details: { ...details, ...changes } });
  const changeRow = (i: number, changes: Partial<VariantDraft>) =>
    patch({
      variants: variants.map((v, j) => (i === j ? { ...v, ...changes } : v)),
    });
  function select(i: number) {
    const id = variants[i]?.variantId;
    focus(id ? undefined : i);
    if (id) setParam("variant", id);
  }
  function discard() {
    setDraft(undefined);
    edit(undefined);
    setError("");
    focus(undefined);
    showMatrix(false);
  }
  async function perform(key: string, work: () => Promise<void>) {
    if (!manager || !begin(key)) return;
    setError("");

    try {
      await work();
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to save changes.",
      );
    } finally {
      finish();
    }
  }
  function saveCategory() {
    void perform("category", async () => {
      await run(api.admin.saveCategory, {
        path: details.category!.trim(),
        definitions: definitionRows(defs),
      });
      edit(undefined);
    });
  }
  function save() {
    if (!dirty) return;
    void perform("product", async () => {
      if (!form.title.trim()) throw Error("Enter a product title.");
      if (definitions || (details.category?.trim() && !category))
        throw Error("Save the category before saving the product.");
      const result = await run(api.admin.saveProduct, {
        productId: product?._id,
        title: form.title.trim(),
        description: form.description.trim(),
        handle: form.handle.trim() || undefined,
        status: form.status,
        details: {
          ...details,
          sizeGuide: details.sharedContent?.some(
            (ref) => ref.placement === "sizeGuide",
          )
            ? undefined
            : details.sizeGuide,
          tags: form.tags,
          category: details.category?.trim() || undefined,
          parameters: details.parameters?.filter((p) => p.value.trim()),
        },
        options,
        collectionIds: form.collectionIds,
        variants: variants.map((v, i) =>
          variantInput(
            {
              ...v,
              selectedOptions: options.map((o) => ({
                name: o.name,
                value:
                  v.selectedOptions.find((x) => x.name === o.name)?.value ?? "",
              })),
            },
            i,
          ),
        ),
      });
      if (!product) setCreated(result.productId);
      discard();
    });
  }
  function generate() {
    try {
      const current = variants.map((v) => ({
        ...v,
        selectedOptions: options.map((o) => {
          const value = v.selectedOptions.find((x) => x.name === o.name)?.value;
          if (
            (!value || !o.values.includes(value)) &&
            (variants.length > 1 || v.variantId)
          )
            throw Error(
              "Choose valid option values for each existing variant first.",
            );
          return { name: o.name, value: value || o.values[0] };
        }),
      }));
      const added = missingCombinations(
        options,
        current.map((v) => v.selectedOptions),
      );
      patch({
        variants: [
          ...current,
          ...added.map((selectedOptions) => ({
            ...variantDraft(),
            selectedOptions,
            price: current[0].price,
          })),
        ],
      });
      setError("");
      showMatrix(true);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Invalid product options",
      );
    }
  }
  const stockField = (
    v: VariantDraft,
    i: number,
    l: Doc<"locations">,
    label: string,
  ) => {
    const row = v.stock.find((s) => s.locationId === l._id);
    const onHand =
      data.inventoryLevels.find(
        (s) => s.variantId === v.variantId && s.locationId === l._id,
      )?.onHand ?? 0n;
    return (
      <Text
        key={l._id}
        label={label}
        value={row?.quantity ?? String(onHand)}
        change={(quantity) =>
          changeRow(i, {
            stock: [
              ...v.stock.filter((s) => s.locationId !== l._id),
              {
                locationId: l._id,
                quantity,
                expectedOnHand: row?.expectedOnHand ?? onHand,
              },
            ],
          })
        }
      />
    );
  };
  const optionSelectors = (v: VariantDraft, i: number) =>
    options.map((o, j) => {
      const current = v.selectedOptions.find((s) => s.name === o.name)?.value;
      return (
        <Choice
          key={j}
          label={
            !product && i === 0 && j === 0
              ? "Initial variant"
              : o.name + " · " + t("Option value")
          }
          value={current && o.values.includes(current) ? current : ""}
          items={o.values.map((value) => [value, value])}
          empty="Choose a value"
          change={(value) =>
            changeRow(i, {
              selectedOptions: [
                ...v.selectedOptions.filter((s) => s.name !== o.name),
                { name: o.name, value },
              ],
            })
          }
        />
      );
    });
  const heading = product?.title ?? t("Add product");
  const suggestions = (field: "brand" | "productType") => [
    ...new Set(
      data.products.flatMap((p) =>
        p.details?.[field] ? [p.details[field]] : [],
      ),
    ),
  ];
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
          save();
        }}
      >
        {(dirty || busy || error) && (
          <div className="save-bar">
            <span>
              {busy
                ? t(pending === "upload" ? "Uploading…" : "Saving…")
                : dirty
                  ? t("Unsaved changes")
                  : t("Product media")}
            </span>
            <Button
              variant="outline"
              type="button"
              disabled={busy}
              onClick={discard}
            >
              {t("Discard")}
            </Button>
            <Button
              type="submit"
              aria-busy={pending === "product"}
              disabled={busy || !dirty}
            >
              {t("Save")}
            </Button>
            {error && <FieldError>{errorText(error)}</FieldError>}
          </div>
        )}
        <FieldSet disabled={busy} className="detail-grid">
          <div className="detail-main">
            {manager ? (
              <>
                <Card className="card product-fields">
                  <Field className="product-title">
                    <FieldLabel htmlFor="product-title">
                      {t("Product title")}
                    </FieldLabel>
                    <Input
                      id="product-title"
                      required
                      value={form.title}
                      placeholder={t("Add product title")}
                      onChange={(e) => patch({ title: e.target.value })}
                    />
                  </Field>
                  <Text
                    label="Subtitle"
                    value={details.subtitle}
                    change={(subtitle) => update({ subtitle })}
                  />
                  <Text
                    label="Description"
                    markdown
                    value={form.description}
                    hint={t("Add a product description")}
                    change={(description) => patch({ description })}
                  />
                </Card>
                <Card className="card product-fields">
                  <MediaFields
                    details={details}
                    options={options}
                    run={run}
                    uploading={pending === "upload"}
                    perform={(work) => perform("upload", work)}
                    update={update}
                  />
                </Card>
                <Card className="card product-fields">
                  <CategoryFields
                    data={data}
                    definitions={defs}
                    edit={edit}
                    saving={pending === "category"}
                    save={saveCategory}
                    details={details}
                    update={update}
                  />
                </Card>
              </>
            ) : (
              <>
                <div className="product-media">
                  {product?.imageUrls.map((url) => (
                    <img key={url} src={publicMediaUrl(url)} alt={form.title} />
                  ))}
                  {!product?.imageUrls.length && (
                    <small>{t("No product images")}</small>
                  )}
                </div>
                <p>{form.description || t("No description")}</p>
              </>
            )}
            <Card className="card product-fields">
              <h2>{t("Variants")}</h2>
              {manager && (
                <>
                  <Disclosure label={t("Product options")}>
                    <Repeat
                      rows={form.options}
                      ordered
                      change={(options) => patch({ options })}
                      add="Add option"
                      empty={{ name: "", values: "" }}
                    >
                      {(o, set) => (
                        <div className="edit-grid">
                          <Text
                            label="Option name"
                            value={o.name}
                            change={(name) => set({ ...o, name })}
                            hint={t("Finish")}
                          />
                          <Text
                            label="Option values"
                            value={o.values}
                            change={(values) => set({ ...o, values })}
                            hint={t("Oak, Walnut")}
                          />
                        </div>
                      )}
                    </Repeat>
                    {!product && variants.length === 1 && (
                      <div className="edit-grid">
                        {optionSelectors(variants[0], 0)}
                      </div>
                    )}
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={generate}
                    >
                      {t("Generate missing combinations")}
                    </Button>
                    <small>
                      {t(
                        "Adds up to 100 at a time. Remove unwanted new rows before saving.",
                      )}
                    </small>
                  </Disclosure>
                  {(product || variants.length > 1) && (
                    <Disclosure
                      label={t("Edit variant matrix")}
                      open={matrix}
                      onOpenChange={showMatrix}
                    >
                      {matrix && (
                        <Repeat
                          rows={variants}
                          ordered
                          change={(rows) => {
                            patch({ variants: rows });
                            focus(Math.max(0, rows.indexOf(selected)));
                          }}
                          canRemove={(v) => !v.variantId && variants.length > 1}
                        >
                          {(v, set, i) => (
                            <>
                              <strong>
                                {v.sku || t("New variant")} · {i + 1}
                              </strong>
                              <div className="edit-grid">
                                {optionSelectors(v, i)}
                                <Text
                                  label="Row SKU"
                                  value={v.sku}
                                  change={(sku) => set({ ...v, sku })}
                                />
                                <Text
                                  label="Row price"
                                  value={v.price}
                                  change={(price) => set({ ...v, price })}
                                />
                                {stockNote(v) ? (
                                  <small>{t(stockNote(v)!)}</small>
                                ) : (
                                  locations.map((l) =>
                                    stockField(
                                      v,
                                      i,
                                      l,
                                      t("On hand") + " · " + l.name,
                                    ),
                                  )
                                )}
                              </div>
                              <Check
                                label="Available for sale"
                                value={v.active}
                                change={(active) => set({ ...v, active })}
                              />
                            </>
                          )}
                        </Repeat>
                      )}
                    </Disclosure>
                  )}
                </>
              )}
              <div
                className={
                  product || variants.length > 1
                    ? "variant-editor"
                    : "product-fields"
                }
              >
                {(product || variants.length > 1) && (
                  <div className="variant-list">
                    {variants.map((v, i) => {
                      const counts = locations.map((l) =>
                        v.variantId
                          ? availableAt(data, v.variantId, l._id)
                          : 0n,
                      );
                      const available = counts.includes(unlimited)
                        ? unlimited
                        : counts.reduce((a, b) => a + b, 0n);
                      return (
                        <Button
                          variant="outline"
                          className="block h-auto w-full min-w-0 border-transparent px-2 text-left whitespace-normal shadow-none"
                          key={v.variantId ?? i}
                          type="button"
                          aria-pressed={i === index}
                          onClick={() => select(i)}
                        >
                          {v.selectedOptions
                            .map((o) => o.name + ": " + o.value)
                            .join(", ") ||
                            v.sku ||
                            t("New variant")}
                          <small>
                            {manager &&
                              /^\d+(\.\d{1,2})?$/.test(v.price) &&
                              money(minor(v.price)) + " · "}
                            {v.active
                              ? available === unlimited
                                ? t("Not tracked")
                                : t("{count} available", { count: available })
                              : t("Disabled")}
                          </small>
                        </Button>
                      );
                    })}
                  </div>
                )}
                {selected ? (
                  <div className="variant-body">
                    {manager ? (
                      <VariantFields
                        v={selected}
                        patch={(changes) => changeRow(index, changes)}
                        data={data}
                        definitions={definitionRows(defs)}
                        images={
                          details.media
                            ?.filter((m) => m.kind === "image")
                            .map((m) => m.url) ?? []
                        }
                      />
                    ) : (
                      <strong>{selected.sku}</strong>
                    )}
                    <h2>{t("Inventory")}</h2>
                    {!locations.length && (
                      <small>{t("No active locations")}</small>
                    )}
                    {note && <small>{t(note)}</small>}
                    {locations.map((l, i) => {
                      if (!selected.variantId)
                        return note
                          ? null
                          : stockField(
                              selected,
                              index,
                              l,
                              i ? t("On hand") + " · " + l.name : "On hand",
                            );
                      const level = data.inventoryLevels.find(
                        (s) =>
                          s.locationId === l._id &&
                          s.variantId === selected.variantId,
                      );
                      const onHand = level?.onHand ?? 0n,
                        committed = level?.committed ?? 0n;
                      const available = availableAt(
                        data,
                        selected.variantId,
                        l._id,
                      );
                      return (
                        <div key={l._id} className="variant-stock">
                          <div>
                            <strong>{l.name}</strong>
                            <small>
                              {t(
                                "{available} available · {committed} committed · {onHand} on hand",
                                {
                                  available:
                                    available === unlimited
                                      ? t("Not tracked")
                                      : available,
                                  committed,
                                  onHand,
                                },
                              )}
                            </small>
                            {!!level?.backordered && (
                              <small>
                                {t("{count} backordered", {
                                  count: level.backordered,
                                })}
                              </small>
                            )}
                          </div>
                          {manager && !note && (
                            <Button
                              variant="outline"
                              type="button"
                              disabled={dirty}
                              onClick={() =>
                                open({
                                  view: "stock",
                                  id: JSON.stringify([
                                    selected.variantId,
                                    l._id,
                                  ]),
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
            {manager && (
              <Card className="card product-fields">
                <ProductContent
                  details={details}
                  options={options}
                  data={data}
                  update={update}
                  productId={product?._id}
                />
                <Disclosure label={t("Search engine listing")}>
                  <Text
                    label="URL handle"
                    value={form.handle}
                    change={(handle) => patch({ handle })}
                  />
                  <Text
                    label="Search title"
                    value={details.seoTitle}
                    change={(seoTitle) => update({ seoTitle })}
                  />
                  <Text
                    label="Search description"
                    value={details.seoDescription}
                    multiline
                    change={(seoDescription) => update({ seoDescription })}
                  />
                </Disclosure>
              </Card>
            )}
          </div>
          <div className="detail-aside">
            <div className="product-fields">
              {manager ? (
                <Choice
                  label="Status"
                  value={form.status}
                  items={[
                    ["active", t("Active")],
                    ["draft", t("Draft")],
                    ["archived", t("Archived")],
                  ]}
                  change={(status) => patch({ status })}
                />
              ) : (
                <Badge text={form.status} />
              )}
              {manager && (
                <FieldDescription className="text-xs">
                  {t(
                    form.status === "active" &&
                      !details.channels?.some(
                        (c) =>
                          c.name.trim().toLowerCase() === "online" &&
                          !c.published,
                      )
                      ? "Active variants appear in the online store."
                      : "Hidden from the online store.",
                  )}
                </FieldDescription>
              )}
              {manager && <Channels details={details} update={update} />}
            </div>
            {manager && (
              <>
                <div className="product-fields">
                  <Text
                    label="Brand"
                    value={details.brand}
                    options={suggestions("brand")}
                    change={(brand) => update({ brand })}
                  />
                  <Text
                    label="Product type"
                    value={details.productType}
                    options={suggestions("productType")}
                    change={(productType) => update({ productType })}
                  />
                  <TagEditor
                    data={data}
                    system="products"
                    tags={form.tags}
                    onChange={(tags) => patch({ tags })}
                  />
                </div>
                <div className="product-fields">
                  <h2>{t("Collections")}</h2>
                  {data.collections.map((c) => (
                    <Check
                      key={c._id}
                      label={c.title}
                      value={form.collectionIds.includes(c._id)}
                      change={(on) =>
                        patch({
                          collectionIds: on
                            ? [...form.collectionIds, c._id]
                            : form.collectionIds.filter((id) => id !== c._id),
                        })
                      }
                    />
                  ))}
                  {!data.collections.length && (
                    <small>{t("No collections")}</small>
                  )}
                </div>
              </>
            )}
          </div>
        </FieldSet>
      </form>
      {manager && product && product.options.length > 0 && (
        <Disclosure
          label={t("Add variant")}
          hidden={dirty}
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
