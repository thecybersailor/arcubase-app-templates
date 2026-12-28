import { stockNote } from "./inventory";
import { publicMediaUrl } from "./lib/media";
import { useI18n } from "./i18n";
import { decimal, minor, Disclosure, type Doc, type Snapshot } from "./ui";
import { Check, Choice, Repeat, Text } from "./ProductFields";
import type { Selection } from "./productMatrix";

type Variant = Doc<"productVariants">;
type LocationId = Doc<"locations">["_id"];
type Definition = Doc<"productCategories">["definitions"][number];

const format = (v?: bigint) => (v === undefined ? "" : decimal(v));
const number = (v?: bigint) => v?.toString() ?? "";
function integer(value: string) {
  if (!/^\d+$/.test(value.trim())) throw Error("Enter a whole number.");
  return BigInt(value);
}
const optional = (value: string) => (value.trim() ? integer(value) : undefined);

export function variantDraft(v?: Variant) {
  const r = v?.rules,
    p = v?.privateTerms;
  return {
    variantId: v?._id,
    sku: v?.sku ?? "",
    barcode: v?.barcode ?? "",
    imageUrl: v?.imageUrl ?? "",
    selectedOptions: v?.selectedOptions ?? [],
    price: v?.priceMinor === 0n ? "" : format(v?.priceMinor),
    compareAt: format(v?.compareAtMinor),
    active: v?.active ?? true,
    stock: [] as {
      locationId: LocationId;
      quantity: string;
      expectedOnHand: bigint;
    }[],
    parameters: r?.parameters ?? [],
    weight: number(r?.weightGrams),
    shipping: r?.requiresShipping ?? true,
    minimum: number(r?.minimum),
    maximum: number(r?.maximum),
    increment: number(r?.increment),
    tiers:
      r?.tiers?.map((x) => ({
        minimum: number(x.minimum),
        price: format(x.priceMinor),
      })) ?? [],
    unit: r?.unit ?? "",
    unitQuantity: number(r?.unitQuantity),
    tracked: r?.tracked ?? true,
    allowBackorder: r?.allowBackorder ?? false,
    taxable: r?.taxable ?? true,
    origin: r?.origin ?? "",
    hsCode: r?.hsCode ?? "",
    bundle:
      r?.bundle?.map((x) => ({
        variantId: x.variantId,
        quantity: number(x.quantity),
      })) ?? [],
    offers:
      r?.offers?.map((x) => ({
        locationId: x.locationId,
        price: format(x.priceMinor),
        pickup: x.pickup ?? "",
      })) ?? [],
    routes:
      r?.routes?.map((x) => ({
        locationId: x.locationId,
        country: x.country,
        service: x.service,
        first: format(x.firstMinor),
        additional: format(x.additionalMinor),
        days: x.days,
      })) ?? [],
    markets:
      r?.markets?.map((x) => ({
        country: x.country,
        currency: x.currency,
        price: format(x.priceMinor),
        tax: format(x.taxBps),
      })) ?? [],
    cost: format(p?.costMinor),
    supplier: p?.supplier ?? "",
    customers:
      p?.customerPrices?.map((x) => ({
        customerId: x.customerId,
        locationId: x.locationId,
        price: format(x.priceMinor),
      })) ?? [],
  };
}
export type VariantDraft = ReturnType<typeof variantDraft>;

export function variantInput(v: VariantDraft, index: number) {
  if (!v.sku.trim()) throw Error("Enter a SKU for each variant.");
  return {
    variantId: v.variantId,
    sku: v.sku.trim(),
    barcode: v.barcode.trim() || undefined,
    imageUrl: v.imageUrl.trim() || undefined,
    selectedOptions: v.selectedOptions,
    priceMinor: minor(v.price.trim()),
    compareAtMinor: v.compareAt ? minor(v.compareAt.trim()) : undefined,
    active: v.active,
    rules: {
      position: BigInt(index),
      parameters: v.parameters.filter((p) => p.value.trim()),
      weightGrams: optional(v.weight),
      requiresShipping: v.shipping,
      minimum: optional(v.minimum),
      maximum: optional(v.maximum),
      increment: optional(v.increment),
      tiers: v.tiers.map((x) => ({
        minimum: integer(x.minimum),
        priceMinor: minor(x.price),
      })),
      unit: v.unit.trim() || undefined,
      unitQuantity: optional(v.unitQuantity),
      tracked: v.tracked,
      allowBackorder: v.allowBackorder,
      taxable: v.taxable,
      origin: v.origin.trim() || undefined,
      hsCode: v.hsCode.trim() || undefined,
      bundle: v.bundle.map((x) => ({ ...x, quantity: integer(x.quantity) })),
      offers: v.offers.map((x) => ({
        locationId: x.locationId,
        priceMinor: minor(x.price),
        pickup: x.pickup.trim() || undefined,
      })),
      routes: v.routes.map(({ first, additional, ...x }) => ({
        ...x,
        firstMinor: minor(first),
        additionalMinor: minor(additional),
      })),
      markets: v.markets.map(({ price, tax, ...x }) => ({
        ...x,
        priceMinor: minor(price),
        taxBps: minor(tax),
      })),
    },
    privateTerms: {
      costMinor: v.cost ? minor(v.cost) : undefined,
      supplier: v.supplier.trim() || undefined,
      customerPrices: v.customers.map((x) => ({
        customerId: x.customerId,
        locationId: x.locationId || undefined,
        priceMinor: minor(x.price),
      })),
    },
    stock: (stockNote(v) ? [] : v.stock)
      .map(({ quantity, ...x }) => ({ ...x, onHand: integer(quantity) }))
      .filter((x) => x.onHand !== x.expectedOnHand),
  };
}

export function Parameters({
  definitions,
  rows,
  change,
}: {
  definitions: Definition[];
  rows: Selection;
  change: (rows: Selection) => void;
}) {
  const { t } = useI18n();
  const extra = rows.filter((p) => !definitions.some((d) => d.name === p.name));
  const known = rows.filter((p) => !extra.includes(p));
  return (
    <div className="product-fields">
      {definitions.map((d) => {
        const label = [d.group, d.name, d.unit].filter(Boolean).join(" · ");
        const value = rows.find((p) => p.name === d.name)?.value ?? "";
        const update = (value: string) =>
          change([
            ...rows.filter((p) => p.name !== d.name),
            { name: d.name, value },
          ]);
        return d.kind === "choice" ? (
          <Choice
            key={d.name}
            label={label}
            value={value}
            change={update}
            items={(d.choices ?? []).map((v) => [v, v])}
            empty="Choose a value"
          />
        ) : (
          <Text
            key={d.name}
            label={label}
            value={value}
            change={update}
            decimal={d.kind === "number"}
          />
        );
      })}
      <Repeat
        rows={extra}
        change={(extra) => change([...known, ...extra])}
        add="Add parameter"
        empty={definitions.length ? undefined : { name: "", value: "" }}
      >
        {(p, set) => (
          <div className="edit-grid">
            <Text
              label="Parameter"
              value={p.name}
              change={(name) => set({ ...p, name })}
            />
            <Text
              label="Parameter value"
              value={p.value}
              change={(value) => set({ ...p, value })}
            />
          </div>
        )}
      </Repeat>
    </div>
  );
}

export function VariantFields({
  data,
  v,
  patch,
  definitions,
  images,
}: {
  data: Snapshot;
  v: VariantDraft;
  patch: (changes: Partial<VariantDraft>) => void;
  definitions: Definition[];
  images: string[];
}) {
  const { t } = useI18n();
  const locations: [LocationId, string][] = data.locations
    .filter((l) => l.active)
    .map((l) => [l._id, l.name]);
  const first = locations[0]?.[0];
  const productId = data.productVariants.find(
    (row) => row._id === v.variantId,
  )?.productId;
  const components = data.productVariants.filter(
    (x) =>
      x.productId !== productId &&
      x.active &&
      !x.rules?.bundle?.length &&
      x.rules?.tracked !== false &&
      !x.rules?.allowBackorder,
  );
  const text = (
    label: string,
    key: {
      [K in keyof VariantDraft]: VariantDraft[K] extends string ? K : never;
    }[keyof VariantDraft],
    hint?: string,
  ) => (
    <Text
      label={label}
      value={v[key]}
      change={(value) => patch({ [key]: value })}
      hint={hint}
    />
  );
  const cost = /^\d+(\.\d{1,2})?$/;
  const profit =
    cost.test(v.cost) && cost.test(v.price)
      ? minor(v.price) - minor(v.cost)
      : undefined;
  return (
    <>
      <div className="edit-grid">
        {text("Price", "price", "0.00")}
        {text("Compare-at price", "compareAt")}
        {text("SKU", "sku")}
        {text("Barcode", "barcode")}
      </div>
      <Check
        label="Available for sale"
        value={v.active}
        change={(active) => patch({ active })}
      />
      <Text
        label="Variant image URL"
        options={images}
        value={v.imageUrl}
        change={(imageUrl) => patch({ imageUrl })}
      />
      {v.imageUrl && (
        <img
          className="edit-preview"
          src={publicMediaUrl(v.imageUrl)}
          alt={v.sku}
        />
      )}
      <Disclosure label={t("Variant parameters")}>
        <Parameters
          rows={v.parameters}
          definitions={definitions}
          change={(parameters) => patch({ parameters })}
        />
      </Disclosure>
      <Disclosure label={t("Quantity and pricing")}>
        <div className="edit-grid">
          {text("Minimum quantity", "minimum", "1")}
          {text("Maximum quantity", "maximum")}
          {text("Increment", "increment", "1")}
          {text("Base unit", "unit", "100 mL")}
          {text("Units per item", "unitQuantity", "5")}
        </div>
        <Repeat
          rows={v.tiers}
          change={(tiers) => patch({ tiers })}
          add="Add price break"
          empty={{ minimum: "", price: "" }}
        >
          {(x, set) => (
            <div className="edit-grid">
              <Text
                label="From quantity"
                value={x.minimum}
                change={(minimum) => set({ ...x, minimum })}
              />
              <Text
                label="Item price"
                value={x.price}
                change={(price) => set({ ...x, price })}
              />
            </div>
          )}
        </Repeat>
      </Disclosure>
      <Disclosure label={t("Supplier, margin and customer pricing")}>
        <div className="edit-grid">
          {text("Supplier", "supplier")}
          {text("Unit cost", "cost")}
        </div>
        {profit !== undefined && (
          <small>
            {t("Gross profit")} · {profit < 0n ? "−" : ""}
            {decimal(profit < 0n ? -profit : profit)}{" "}
            {minor(v.price) > 0n &&
              " (" + Number((profit * 10000n) / minor(v.price)) / 100 + "%)"}
          </small>
        )}
        <Repeat
          rows={v.customers}
          change={(customers) => patch({ customers })}
          add="Add customer price"
          empty={
            data.customers.length
              ? {
                  customerId: data.customers[0]._id,
                  locationId: undefined,
                  price: "",
                }
              : undefined
          }
        >
          {(x, set) => (
            <div className="edit-grid">
              <Choice
                label="Customer"
                value={x.customerId}
                items={data.customers.map((c) => [
                  c._id,
                  c.displayName + " · " + c.email,
                ])}
                change={(customerId) => set({ ...x, customerId })}
              />
              <Choice
                label="Location"
                value={x.locationId}
                items={locations}
                empty="All locations"
                change={(locationId) => set({ ...x, locationId })}
              />
              <Text
                label="Customer price"
                value={x.price}
                change={(price) => set({ ...x, price })}
              />
            </div>
          )}
        </Repeat>
      </Disclosure>
      <Disclosure label={t("Markets, tax and customs")}>
        <Check
          label="Taxable"
          value={v.taxable}
          change={(taxable) => patch({ taxable })}
        />
        <div className="edit-grid">
          {text("Country of origin", "origin", "CN")}
          {text("HS code", "hsCode")}
        </div>
        <Repeat
          rows={v.markets}
          change={(markets) => patch({ markets })}
          add="Add market"
          empty={{ country: "", currency: "", price: "", tax: "0" }}
        >
          {(x, set) => (
            <div className="edit-grid">
              <Text
                label="Country code"
                value={x.country}
                hint="US"
                change={(country) => set({ ...x, country })}
              />
              <Text
                label="Currency"
                value={x.currency}
                hint="USD"
                change={(currency) => set({ ...x, currency })}
              />
              <Text
                label="Market price"
                value={x.price}
                change={(price) => set({ ...x, price })}
              />
              <Text
                label="Tax rate (%)"
                value={x.tax}
                change={(tax) => set({ ...x, tax })}
              />
            </div>
          )}
        </Repeat>
      </Disclosure>
      <Disclosure label={t("Inventory policy and bundles")}>
        <Check
          label="Track inventory"
          value={v.tracked}
          change={(tracked) => patch({ tracked })}
        />
        <Check
          label="Continue selling when out of stock"
          value={v.allowBackorder}
          change={(allowBackorder) => patch({ allowBackorder })}
        />
        <Repeat
          rows={v.bundle}
          change={(bundle) => patch({ bundle })}
          add="Add bundle component"
          empty={
            components.length
              ? { variantId: components[0]._id, quantity: "1" }
              : undefined
          }
        >
          {(x, set) => (
            <div className="edit-grid">
              <Choice
                label="Component SKU"
                value={x.variantId}
                items={components.map((c) => [c._id, c.sku])}
                change={(variantId) => set({ ...x, variantId })}
              />
              <Text
                label="Quantity"
                value={x.quantity}
                change={(quantity) => set({ ...x, quantity })}
              />
            </div>
          )}
        </Repeat>
      </Disclosure>
      <Disclosure label={t("Shipping, location pricing and pickup")}>
        <Check
          label="Requires shipping"
          value={v.shipping}
          change={(shipping) => patch({ shipping })}
        />
        {text("Packed weight (g)", "weight")}
        <Repeat
          rows={v.offers}
          change={(offers) => patch({ offers })}
          add="Add location price"
          empty={
            first ? { locationId: first, price: "", pickup: "" } : undefined
          }
        >
          {(x, set) => (
            <div className="edit-grid">
              <Choice
                label="Location"
                value={x.locationId}
                items={locations}
                change={(locationId) => set({ ...x, locationId })}
              />
              <Text
                label="Location price"
                value={x.price}
                change={(price) => set({ ...x, price })}
              />
              <Text
                label="Pickup time"
                value={x.pickup}
                change={(pickup) => set({ ...x, pickup })}
              />
            </div>
          )}
        </Repeat>
        <Repeat
          rows={v.routes}
          change={(routes) => patch({ routes })}
          add="Add shipping route"
          empty={
            first
              ? {
                  locationId: first,
                  country: "",
                  service: "",
                  days: "",
                  first: "",
                  additional: "",
                }
              : undefined
          }
        >
          {(x, set) => (
            <div className="edit-grid">
              <Choice
                label="Location"
                value={x.locationId}
                items={locations}
                change={(locationId) => set({ ...x, locationId })}
              />
              <Text
                label="Country code"
                value={x.country}
                hint="US"
                change={(country) => set({ ...x, country })}
              />
              <Text
                label="Shipping service"
                value={x.service}
                change={(service) => set({ ...x, service })}
              />
              <Text
                label="Delivery days"
                value={x.days}
                hint="3–5"
                change={(days) => set({ ...x, days })}
              />
              <Text
                label="First item"
                value={x.first}
                change={(first) => set({ ...x, first })}
              />
              <Text
                label="Additional item"
                value={x.additional}
                change={(additional) => set({ ...x, additional })}
              />
            </div>
          )}
        </Repeat>
      </Disclosure>
    </>
  );
}
