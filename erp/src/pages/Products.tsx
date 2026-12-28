import { useMutation } from "arcubase/react";
import { api } from "../../arcubase/_generated/api.js";
import { choices, Records, types, tracks } from "../components/Records.js";
import { ProductSheet } from "../components/ProductSheet.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";

export function Products() {
  const {
    filters: { q, filter },
    can,
    creating,
    id,
  } = useWorkspace();
  const state = useView("products", useMutation(api.products.list), {
    q,
    kind: (filter as keyof typeof types) || undefined,
  });
  return (
    <>
      <Records
        state={state}
        detail
        heads={["商品模板", "商品类型", "计量单位", "追踪方式", "SKU"]}
        make={can("product.create") ? "新建商品" : undefined}
        placeholder="搜索商品名称或 SKU"
        all="全部类型"
        options={choices(types)}
        rowKey={(r) => r.templateId}
        cells={(r) => [
          r.name,
          types[r.kind],
          r.unit,
          tracks[r.tracking],
          r.skus.map((s) => s.code).join("、"),
        ]}
      />
      {(creating || id) && <ProductSheet key={id} />}
    </>
  );
}
