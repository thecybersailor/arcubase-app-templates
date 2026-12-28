import { useI18n } from "../i18n.js";
import { useState } from "react";
import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { Input } from "./ui/input.js";
import {
  Actions,
  Panel,
  Field,
  Pick,
  Product,
  Loading,
  choices,
  types,
  tracks,
} from "./Records.js";

export function ProductSheet() {
  const { t } = useI18n();
  const { id, request, go } = useWorkspace();
  const state = useView(
    "products",
    useMutation(api.products.get),
    id ? { templateId: id as Id<"productTemplates"> } : null,
  );
  const create = useMutation(api.products.create);
  const [name, setName] = useState(""),
    [unit, setUnit] = useState("件"),
    [variants, setVariants] = useState("");
  const [kind, setKind] = useState<keyof typeof types>("stock");
  const [tracking, setTracking] = useState<keyof typeof tracks>("none");
  const p = state.data;
  function save() {
    const specs = variants
      .split(/[,，、]/)
      .map((s) => s.trim())
      .filter(Boolean);
    request.submit(
      "products.create",
      (requestId) =>
        create({
          requestId,
          name,
          unit,
          kind,
          tracking: kind === "stock" ? tracking : "none",
          specs,
        }),
      (r) => go("/products/" + r.templateId, ["已保存 {name}", { name: name }]),
    );
  }
  if (id)
    return (
      <Panel title={p?.name || t("商品详情")}>
        {!p ? (
          <Loading state={state} detail />
        ) : (
          <>
            <div>
              {t(types[p.kind])}　·　{p.unit}　·　{t(tracks[p.tracking])}
            </div>
            <h3>{t("商品规格 · {count} 个 SKU", { count: p.skus.length })}</h3>
            {p.skus.map((s) => (
              <section key={s.skuId}>
                <Product sku={{ ...s, name: p.name }} />
              </section>
            ))}
          </>
        )}
      </Panel>
    );
  return (
    <Panel title={t("新建商品")}>
      <Field name={t("商品名称")}>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="pair">
        <Field name={t("商品类型")}>
          <Pick
            v={kind}
            set={(v) => setKind(v as keyof typeof types)}
            list={choices(types, t)}
            label={t("商品类型")}
          />
        </Field>
        <Field name={t("计量单位")}>
          <Input value={unit} onChange={(e) => setUnit(e.target.value)} />
        </Field>
      </div>
      {kind === "stock" && (
        <Field name={t("追踪方式")}>
          <Pick
            v={tracking}
            set={(v) => setTracking(v as keyof typeof tracks)}
            list={choices(tracks, t)}
            label={t("追踪方式")}
          />
        </Field>
      )}
      <Field name={t("规格（可选）")}>
        <Input
          placeholder={t("如 黑色，白色")}
          value={variants}
          onChange={(e) => setVariants(e.target.value)}
        />
        <small>{t("多个规格用逗号分隔，留空自动生成默认 SKU。")}</small>
      </Field>
      <Actions label={t("保存商品")} submit={save} />
    </Panel>
  );
}
