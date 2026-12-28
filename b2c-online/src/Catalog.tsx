import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { TableCell, TableRow } from "@/components/ui/table";
import { useI18n } from "./i18n";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Badge,
  type Snapshot,
  List,
  StatusViews,
  Photo,
  type Context,
  type Panel,
} from "./ui";
import { productHref, queryParam, setParam } from "./navigation";
import "./catalog.css";
export { CatalogPage } from "./CatalogPages";
export { ProductDetail, NewProduct } from "./ProductEditor";

function inventoryRows(data: Snapshot) {
  const products = new Map(data.products.map((p) => [p._id, p]));
  const locations = data.locations.filter((l) => l.active);
  const levels = new Map(
    data.inventoryLevels.map((level) => [
      JSON.stringify([level.variantId, level.locationId]),
      level,
    ]),
  );
  return data.productVariants.flatMap((v) => {
    const product = products.get(v.productId);
    return locations.map((l) => {
      const id = JSON.stringify([v._id, l._id]);
      const level = levels.get(id);
      const onHand = level?.onHand ?? 0n;
      const committed = level?.committed ?? 0n;
      return {
        id,
        v,
        l,
        product,
        onHand,
        committed,
        out: !!level && onHand <= committed,
      };
    });
  });
}

export const outOfStockCount = (data: Snapshot) =>
  inventoryRows(data).filter((row) => row.out).length;

export function Catalog(ctx: Context & { page: string }) {
  const { t } = useI18n();
  const { page, data, money, open } = ctx;
  const { products, productVariants, locations, inventoryLevels } = data;
  const manager = data.role === "manager";
  const status = queryParam("status");
  if (page === "Inventory") {
    const location = queryParam("location");
    const rows = inventoryRows(data);
    return (
      <List
        name="inventory"
        rows={rows.filter(
          (r) =>
            (!location || r.l._id === location) && (status !== "out" || r.out),
        )}
        sorts={{
          Product: (r) => r.product?.title ?? "",
          SKU: (r) => r.v.sku,
          Location: (r) => r.l.name,
          Committed: (r) => r.committed,
          Available: (r) => r.onHand - r.committed,
          "On hand": (r) => r.onHand,
        }}
        terms={(r) => [r.product?.title, r.v.sku, r.l.name].join(" ")}
        headers={[
          "Product",
          "SKU",
          "Location",
          "Committed",
          "Available",
          "On hand",
          ...(manager ? [""] : []),
        ]}
        render={(r) => (
          <TableRow key={r.id}>
            <TableCell>
              {r.product ? (
                <a
                  className="catalog-link"
                  href={productHref(r.product._id, r.v._id)}
                >
                  <Photo product={r.product} />
                  <span>{r.product.title}</span>
                </a>
              ) : (
                t("Unavailable product")
              )}
            </TableCell>
            <TableCell>
              <span className="catalog-code">{r.v.sku}</span>
            </TableCell>
            <TableCell>{r.l.name}</TableCell>
            <TableCell>{r.committed}</TableCell>
            <TableCell>{r.onHand - r.committed}</TableCell>
            <TableCell>{r.onHand}</TableCell>
            {manager && (
              <TableCell>
                <Button
                  variant="outline"
                  type="button"
                  onClick={() => open({ view: "stock", id: r.id })}
                >
                  {t("Adjust")}
                </Button>
              </TableCell>
            )}
          </TableRow>
        )}
      >
        <NativeSelect
          aria-label={t("Location")}
          value={location}
          onChange={(e) => setParam("location", e.target.value)}
        >
          <NativeSelectOption value="">{t("All locations")}</NativeSelectOption>
          {locations
            .filter((l) => l.active)
            .map((l) => (
              <NativeSelectOption key={l._id} value={l._id}>
                {l.name}
              </NativeSelectOption>
            ))}
        </NativeSelect>
        <NativeSelect
          aria-label={t("Stock status")}
          value={status}
          onChange={(e) => setParam("status", e.target.value)}
        >
          <NativeSelectOption value="">{t("All stock")}</NativeSelectOption>
          <NativeSelectOption value="out">
            {t("Out of stock")}
          </NativeSelectOption>
        </NativeSelect>
      </List>
    );
  }
  if (page === "Collections")
    return (
      <List
        name="collections"
        rows={data.collections}
        sorts={{
          Collection: (r) => r.title,
          Status: (r) => Number(r.published),
          Products: (r) =>
            data.collectionProducts.filter((cp) => cp.collectionId === r._id)
              .length,
        }}
        terms={(r) => r.title}
        headers={["Collection", "Status", "Products"]}
        render={(r) => (
          <TableRow key={r._id}>
            <TableCell>
              <a href={"#Collections/" + encodeURIComponent(r._id)}>
                {r.title}
              </a>
            </TableCell>
            <TableCell>
              <Badge text={r.published ? "published" : "draft"} />
            </TableCell>
            <TableCell>
              {
                data.collectionProducts.filter(
                  (cp) => cp.collectionId === r._id,
                ).length
              }
            </TableCell>
          </TableRow>
        )}
      />
    );
  if (page === "Discounts")
    return (
      <List
        name="discounts"
        rows={data.discounts}
        sorts={{
          Code: (r) => r.code,
          Status: (r) => Number(r.active),
          Orders: (r) =>
            data.orders.filter((o) => o.discountId === r._id).length,
        }}
        terms={(r) => r.code}
        headers={["Code", "Status", "Value", "Orders"]}
        render={(r) => (
          <TableRow key={r._id}>
            <TableCell>
              <a href={"#Discounts/" + encodeURIComponent(r._id)}>{r.code}</a>
            </TableCell>
            <TableCell>
              <Badge
                text={r.active ? "active" : "inactive"}
                label={t(r.active ? "Enabled" : "Disabled")}
              />
            </TableCell>
            <TableCell>
              {r.rule.kind === "percentage"
                ? Number(r.rule.basisPoints) / 100 + "%"
                : money(r.rule.amountMinor)}
            </TableCell>
            <TableCell>
              {data.orders.filter((o) => o.discountId === r._id).length}
            </TableCell>
          </TableRow>
        )}
      />
    );
  if (page === "Content")
    return (
      <Card className="pad block">
        <h2>{t("Product media")}</h2>
        <div className="gallery">
          {products.flatMap((p) =>
            p.imageUrls.map((src, i) => (
              <a key={p._id + i} href={productHref(p._id)}>
                <img src={src} alt="" />
                {p.title}
              </a>
            )),
          )}
        </div>
        {!products.some((p) => p.imageUrls.length) && (
          <p>{t("No product images")}</p>
        )}
      </Card>
    );
  const online = page === "Online Store";
  const query = queryParam("q").trim().toLowerCase();
  const rows = products.flatMap((p) => {
    if (online ? p.status !== "active" : status && p.status !== status)
      return [];
    const variants = productVariants.filter(
      (v) => v.productId === p._id && (!online || v.active),
    );
    if (online && !variants.length) return [];
    const matches = query
      ? variants.filter((v) => v.sku.toLowerCase().includes(query))
      : [];
    const match =
      matches.find((v) => v.sku.toLowerCase() === query) ??
      (matches.length === 1 ? matches[0] : undefined);
    const prices = variants
      .map((v) => v.priceMinor)
      .sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));
    const available = inventoryLevels
      .filter(
        (l) =>
          variants.some((v) => v._id === l.variantId) &&
          locations.some((loc) => loc.active && loc._id === l.locationId),
      )
      .reduce((sum, l) => sum + l.onHand - l.committed, 0n);
    return [{ p, variants, match, prices, available }];
  });
  return (
    <List
      name="products"
      selectLabel={(r) => r.p.title}
      rows={rows}
      empty={
        !products.length ? (
          <div>
            <h2>{t("No products yet")}</h2>
            {manager && (
              <Button asChild>
                <a href="#Products/new">{t("Add your first product")}</a>
              </Button>
            )}
          </div>
        ) : online && !rows.length ? (
          t("No active products in the online store")
        ) : undefined
      }
      sorts={{
        Product: (r) => r.p.title,
        Status: (r) => r.p.status,
        Variants: (r) => r.variants.length,
        Available: (r) => r.available,
        Price: (r) => r.prices[0] ?? 0n,
      }}
      terms={({ p, variants }) =>
        [p.title, ...variants.map((v) => v.sku)].join(" ")
      }
      headers={[
        "Product",
        "Status",
        "Variants",
        ...(manager ? ["Price"] : []),
        "Available",
      ]}
      render={({ p, variants, match, prices, available }) => (
        <TableRow key={p._id}>
          <TableCell>
            <a className="catalog-link" href={productHref(p._id, match?._id)}>
              <Photo product={p} />
              <span>
                {p.title}
                {(match || variants.length === 1) && (
                  <small>{(match ?? variants[0]).sku}</small>
                )}
              </span>
            </a>
          </TableCell>
          <TableCell>
            <Badge text={p.status} />
          </TableCell>
          <TableCell>{variants.length}</TableCell>
          {manager && (
            <TableCell>
              {!prices.length
                ? "—"
                : prices[0] === prices.at(-1)
                  ? money(prices[0])
                  : money(prices[0]) + " – " + money(prices.at(-1)!)}
            </TableCell>
          )}
          <TableCell>{available}</TableCell>
        </TableRow>
      )}
    >
      {online ? (
        <small>{t("Active products and variants")}</small>
      ) : (
        <StatusViews
          name="Product status"
          values={["active", "draft", "archived"]}
        />
      )}
    </List>
  );
}

export function CatalogForm({
  panel,
  data,
  open,
  run,
}: Context & { panel: Panel }) {
  const { t } = useI18n();
  const save = async (p: Promise<unknown>) => {
    await p;
    open(null);
  };
  const locations = data.locations.filter((l) => l.active);
  if (panel.view === "location")
    return (
      <Action
        label="Create location"
        submit={(v) =>
          save(
            run(api.admin.createLocation, { code: v("code"), name: v("name") }),
          )
        }
      >
        <Field>
          <FieldLabel htmlFor="location-name">{t("Location name")}</FieldLabel>
          <Input id="location-name" required name="name" />
        </Field>
        <Field>
          <FieldLabel htmlFor="location-code">{t("Code")}</FieldLabel>
          <Input id="location-code" required name="code" />
        </Field>
      </Action>
    );
  if (panel.view === "stock") {
    const [variant, location] = JSON.parse(panel.id);
    const v = data.productVariants.find((v) => v._id === variant)!;
    const l = locations.find((l) => l._id === location)!;
    const stock = data.inventoryLevels.find(
      (s) => s.variantId === variant && s.locationId === location,
    );
    return (
      <Action
        key={String(stock?.onHand)}
        label="Save stock"
        submit={(value) =>
          save(
            run(api.admin.setStock, {
              variantId: v._id,
              locationId: l._id,
              expectedOnHand: stock?.onHand ?? 0n,
              onHand: BigInt(value("qty")),
            }),
          )
        }
      >
        <h3>
          {v.sku} · {l.name}
        </h3>
        <small>
          {t("Committed: {count}", { count: String(stock?.committed ?? 0n) })}
        </small>
        <Field>
          <FieldLabel htmlFor="inventory-on-hand">{t("On hand")}</FieldLabel>
          <Input
            id="inventory-on-hand"
            type="number"
            name="qty"
            required
            min={String(stock?.committed ?? 0n)}
            defaultValue={String(stock?.onHand ?? 0n)}
          />
        </Field>
      </Action>
    );
  }
  return null;
}
