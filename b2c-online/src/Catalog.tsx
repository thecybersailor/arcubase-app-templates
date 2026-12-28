import { useState } from "react";
import { api } from "../arcubase/_generated/api";
import {
  Action,
  Badge,
  Link,
  List,
  Photo,
  minor,
  type Context,
  type Panel,
} from "./ui";

export function Catalog(ctx: Context & { page: string }) {
  const { page, data, money, open } = ctx;
  const { products, productVariants, locations, inventoryLevels } = data;
  if (page === "Inventory") {
    const rows = productVariants.flatMap((v) =>
      locations
        .filter((l) => l.active)
        .map((l) => {
          const product = products.find((p) => p._id === v.productId);
          const level = inventoryLevels.find(
            (s) => s.locationId === l._id && s.variantId === v._id,
          );
          return {
            id: JSON.stringify([v._id, l._id]),
            product,
            v,
            l,
            onHand: level?.onHand ?? 0n,
            committed: level?.committed ?? 0n,
          };
        }),
    );
    return (
      <List
        rows={rows}
        name="inventory"
        terms={(r) => [r.product?.title, r.v.sku, r.l.name].join(" ")}
        headers={[
          "Product",
          "SKU",
          "Location",
          "Committed",
          "Available",
          "On hand",
          "",
        ]}
        render={(r) => (
          <tr key={r.id}>
            <td>
              <Photo product={r.product} />
              {r.product?.title}
            </td>
            <td>{r.v.sku}</td>
            <td>{r.l.name}</td>
            <td>{r.committed}</td>
            <td>{r.onHand - r.committed}</td>
            <td>{r.onHand}</td>
            <td>
              {data.role === "manager" && (
                <button onClick={() => open({ view: "stock", id: r.id })}>
                  Adjust
                </button>
              )}
            </td>
          </tr>
        )}
      />
    );
  }
  if (page === "Collections")
    return (
      <List
        name="collections"
        rows={data.collections}
        terms={(r) => r.title}
        headers={["Collection", "Status", "Products"]}
        render={(r) => (
          <tr key={r._id}>
            <td>{r.title}</td>
            <td>
              <Badge text={r.published ? "published" : "draft"} />
            </td>
            <td>
              {data.collectionProducts
                .filter((cp) => cp.collectionId === r._id)
                .map(
                  (cp) => products.find((p) => p._id === cp.productId)?.title,
                )
                .join(", ")}
            </td>
          </tr>
        )}
      />
    );
  if (page === "Discounts")
    return (
      <List
        name="discounts"
        rows={data.discounts}
        terms={(r) => r.code}
        headers={["Code", "Status", "Value", "Orders"]}
        render={(r) => (
          <tr key={r._id}>
            <td>{r.code}</td>
            <td>
              <Badge text={r.active ? "active" : "inactive"} />
            </td>
            <td>
              {r.rule.kind === "percentage"
                ? Number(r.rule.basisPoints) / 100 + "%"
                : money(r.rule.amountMinor)}
            </td>
            <td>{data.orders.filter((o) => o.discountId === r._id).length}</td>
          </tr>
        )}
      />
    );
  if (page === "Content")
    return (
      <section className="pad">
        <h2>Product media</h2>
        <div className="gallery">
          {products.flatMap((p) =>
            p.imageUrls.map((src, i) => (
              <button
                key={p._id + i}
                onClick={() => open({ view: "item", id: p._id })}
              >
                <img src={src} alt="" />
                {p.title}
              </button>
            )),
          )}
        </div>
        {!products.some((p) => p.imageUrls.length) && <p>No product images</p>}
      </section>
    );
  const rows = productVariants.flatMap((v) =>
    products
      .filter(
        (p) =>
          p._id === v.productId &&
          (page !== "Online Store" || (p.status === "active" && v.active)),
      )
      .map((p) => ({ p, v })),
  );
  return (
    <List
      name="products"
      rows={rows}
      terms={({ p, v }) => p.title + " " + v.sku}
      headers={[
        "Product",
        "Status",
        "SKU",
        ...(data.role === "manager" ? ["Price"] : []),
        "Available",
      ]}
      render={({ p, v }) => (
        <tr key={v._id}>
          <td>
            <Link onClick={() => open({ view: "item", id: p._id })}>
              <Photo product={p} />
              {p.title}
            </Link>
          </td>
          <td>
            <Badge text={p.status} />
          </td>
          <td>{v.sku}</td>
          {data.role === "manager" && <td>{money(v.priceMinor)}</td>}
          <td>
            {inventoryLevels
              .filter((l) => l.variantId === v._id)
              .reduce((n, l) => n + l.onHand - l.committed, 0n)}
          </td>
        </tr>
      )}
    />
  );
}

export function CatalogForm({
  panel,
  data,
  open,
  run,
  money,
}: Context & { panel: Panel }) {
  const [values, setValues] = useState<string[]>([]);
  const [kind, setKind] = useState("percentage");
  const save = async (p: Promise<unknown>) => {
    await p;
    open(null);
  };
  const locations = data.locations.filter((l) => l.active);
  if (panel.view === "product")
    return (
      <Action
        label="Create product"
        submit={(v) => {
          const name = v("option");
          const value = v("selected");
          if ((name || values.length) && (!name || !value))
            throw Error("Enter a name and select an initial variant.");
          return save(
            run(api.admin.createProduct, {
              ...(name
                ? {
                    options: [{ name, values }],
                    selectedOptions: [{ name, value }],
                  }
                : {}),
              title: v("title"),
              sku: v("sku"),
              description: v("description"),
              priceMinor: minor(v("price")),
              ...(v("image") ? { imageUrl: v("image") } : {}),
              ...(locations.length
                ? {
                    locationId: locations.find((l) => l._id === v("location"))!
                      ._id,
                    onHand: BigInt(v("qty")),
                  }
                : {}),
            }),
          );
        }}
      >
        <label>
          Product title
          <input required name="title" />
        </label>
        <label>
          Description
          <textarea name="description" />
        </label>
        <label>
          Image URL
          <input type="url" name="image" placeholder="https://…" />
        </label>
        <div className="pair">
          <label>
            SKU
            <input required name="sku" />
          </label>
          <label>
            Price
            <input required name="price" inputMode="decimal" />
          </label>
        </div>
        {locations.length > 0 && (
          <div className="pair">
            <label>
              Location
              <select name="location">
                {locations.map((l) => (
                  <option key={l._id} value={l._id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              On hand
              <input
                name="qty"
                type="number"
                min="0"
                defaultValue="0"
                required
              />
            </label>
          </div>
        )}
        <details>
          <summary>Product options</summary>
          <label>
            Option name
            <input name="option" placeholder="Finish" />
          </label>
          <label>
            Option values
            <input
              name="values"
              placeholder="Oak, Walnut"
              onChange={(e) =>
                setValues([
                  ...new Set(
                    e.target.value
                      .split(",")
                      .map((v) => v.trim())
                      .filter(Boolean),
                  ),
                ])
              }
            />
          </label>
          <label>
            Initial variant
            <select name="selected" aria-label="Initial variant">
              <option value="">Choose a value</option>
              {values.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        </details>
        <small>New products are published to the online store.</small>
      </Action>
    );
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
        <label>
          Location name
          <input required name="name" />
        </label>
        <label>
          Code
          <input required name="code" />
        </label>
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
        <small>Committed: {stock?.committed ?? 0n}</small>
        <label>
          On hand
          <input
            type="number"
            name="qty"
            required
            min={String(stock?.committed ?? 0n)}
            defaultValue={String(stock?.onHand ?? 0n)}
          />
        </label>
      </Action>
    );
  }
  if (panel.view === "item") {
    const p = data.products.find((p) => p._id === panel.id)!;
    return (
      <>
        <h3>
          <Photo product={p} />
          {p.title} <Badge text={p.status} />
        </h3>
        <p>{p.description}</p>
        {data.productVariants
          .filter((v) => v.productId === p._id)
          .map((v) => (
            <p key={v._id}>
              {v.sku} ·{" "}
              {v.selectedOptions.map((x) => x.name + ": " + x.value).join(", ")}{" "}
              {data.role === "manager" && money(v.priceMinor)}
            </p>
          ))}
        {data.role === "manager" && p.options.length > 0 && (
          <Action
            label="Add variant"
            submit={(v) =>
              run(api.admin.addVariant, {
                productId: p._id,
                sku: v("sku"),
                priceMinor: minor(v("price")),
                selectedOptions: p.options.map((o, i) => ({
                  name: o.name,
                  value: v("value" + i),
                })),
              })
            }
          >
            {p.options.map((o, i) => (
              <label key={o.name}>
                {o.name}
                <select aria-label={o.name} name={"value" + i}>
                  {o.values.map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            ))}
            <div className="pair">
              <label>
                Variant SKU
                <input required name="sku" />
              </label>
              <label>
                Variant price
                <input required name="price" inputMode="decimal" />
              </label>
            </div>
          </Action>
        )}
        {data.role === "manager" && (
          <Action
            label="Save status"
            submit={(v) =>
              save(
                run(api.admin.setProductStatus, {
                  productId: p._id,
                  status:
                    v("status") === "draft"
                      ? "draft"
                      : v("status") === "archived"
                        ? "archived"
                        : "active",
                }),
              )
            }
          >
            <label>
              Status
              <select name="status" defaultValue={p.status}>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </select>
            </label>
          </Action>
        )}
      </>
    );
  }
  if (panel.view === "collection")
    return (
      <Action
        label="Create collection"
        submit={(v) =>
          save(
            run(api.admin.createCollection, {
              title: v("title"),
              productIds: data.products
                .filter((p) => v(p._id))
                .map((p) => p._id),
            }),
          )
        }
      >
        <label>
          Title
          <input name="title" required />
        </label>
        {data.products.map((p) => (
          <label className="check" key={p._id}>
            <input type="checkbox" name={p._id} />
            {p.title}
          </label>
        ))}
      </Action>
    );
  return (
    <Action
      label="Create discount"
      submit={(v) =>
        save(
          run(api.admin.createDiscount, {
            code: v("code"),
            rule:
              kind === "percentage"
                ? { kind: "percentage", basisPoints: minor(v("amount")) }
                : { kind: "fixed", amountMinor: minor(v("amount")) },
          }),
        )
      }
    >
      <label>
        Discount code
        <input name="code" required />
      </label>
      <label>
        Type
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="percentage">Percentage</option>
          <option value="fixed">Fixed amount</option>
        </select>
      </label>
      <label>
        {kind === "percentage" ? "Percentage (%)" : "Amount"}
        <input
          required
          name="amount"
          type="number"
          min="0.01"
          max={kind === "percentage" ? 100 : undefined}
          step="0.01"
        />
      </label>
    </Action>
  );
}
