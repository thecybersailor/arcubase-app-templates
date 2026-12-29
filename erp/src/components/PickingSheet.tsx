import { useI18n } from "../i18n.js";
import { useState } from "react";
import { useMutation } from "arcubase/react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { api } from "../../arcubase/_generated/api.js";
import type { Id } from "../../arcubase/_generated/dataModel.js";
import { useView } from "../lib/useView.js";
import { useWorkspace } from "../lib/workspace.js";
import { add, positive, sub } from "../lib/decimal.js";
import { entries, preview, type Edits, type Entry } from "../lib/picking.js";
import { warehouseChoices } from "../pages/Stock.js";
import { Button } from "./ui/button.js";
import { Input } from "./ui/input.js";
import { Badge } from "./ui/badge.js";
import {
  Actions,
  Field,
  Num,
  Pick,
  Panel,
  Notice,
  Product,
  Loading,
  Link,
  Status,
  flow,
  productName,
  tracks,
} from "./Records.js";
import { Supply, skuChoices } from "./Supply.js";
import { BackorderDialog } from "./BackorderDialog.js";
import { ReturnDialog, type ReturnDraft } from "./ReturnDialog.js";

function Transfer() {
  const { t } = useI18n();
  const { request, go } = useWorkspace();
  const transfer = useMutation(api.operations.transfer);
  const state = useView("options", useMutation(api.options.forForm), {
    kind: "调拨",
  });
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [skuId, setSkuId] = useState(""),
    [qty, setQty] = useState("");
  const options = state.data;
  if (!options) return <Loading state={state} />;
  if (options.missing.length)
    return (
      <Notice>
        {t("缺少{items}，暂时无法创建调拨单。", {
          items: options.missing.map((item) => t(item)).join(t("、")),
        })}
      </Notice>
    );
  const warehouses = warehouseChoices(options.warehouses);
  const fromWarehouseId = (from || warehouses[0].value) as Id<"warehouses">;
  const toWarehouseId = (to || warehouses[1].value) as Id<"warehouses">;
  const sku = options.skus.find((s) => s.skuId === skuId) ?? options.skus[0];
  function save() {
    request.submit(
      "operations.transfer",
      (requestId) =>
        transfer({
          requestId,
          fromWarehouseId,
          toWarehouseId,
          skuId: sku.skuId,
          qty,
        }),
      (r) =>
        go("/operations/" + r.pickingId, ["已保存 {name}", { name: r.no }]),
    );
  }
  return (
    <>
      <div className="pair">
        <Field name={t("来源仓库")}>
          <Pick
            list={warehouses}
            label={t("来源仓库")}
            v={fromWarehouseId}
            set={setFrom}
          />
        </Field>
        <Field name={t("目标仓库")}>
          <Pick
            list={warehouses}
            label={t("目标仓库")}
            v={toWarehouseId}
            set={setTo}
          />
        </Field>
      </div>
      <Field name={t("调拨商品")}>
        <Pick
          label={t("调拨商品")}
          list={skuChoices(options)}
          v={sku.skuId}
          set={setSkuId}
        />
      </Field>
      <Field name={t("需求量（{unit}）", { unit: sku.unit })}>
        <Num label={t("需求量")} v={qty} set={setQty} />
      </Field>
      <Supply sku={sku} warehouseId={fromWarehouseId} qty={qty} />
      <Actions label={t("创建调拨单")} submit={save} />
    </>
  );
}

export function PickingSheet() {
  const { t } = useI18n();
  const { id, request, can } = useWorkspace();
  const state = useView(
    "operations",
    useMutation(api.operations.get),
    id ? { pickingId: id as Id<"pickings"> } : null,
  );
  const validate = useMutation(api.operations.validate);
  const reverse = useMutation(api.returns.validate);
  const reserve = useMutation(api.operations.reserve);
  const [edits, setEdits] = useState<Edits>({});
  const [reviewed, setReviewed] = useState<string>();
  const [back, setBack] = useState(false);
  const [ret, setRet] = useState<ReturnDraft>();
  if (!id)
    return (
      <Panel title={t("新建内部调拨")}>
        <Transfer />
      </Panel>
    );
  const op = state.data;
  if (!op)
    return (
      <Panel title={t("作业详情")}>
        <Loading state={state} detail />
      </Panel>
    );
  const done = op.status === "已完成",
    isReturn = op.relation === "退货";
  const execute = can("operations.execute");
  const internal =
    op.kind === "发货" || op.kind === "内部调拨" || op.kind === "采购退货";
  const args = { pickingId: op.pickingId, expectedVersion: op.version };
  const { lines, balances, remaining, warnings, error } = preview(op, edits);
  const version = JSON.stringify([op.version, op.balances]);
  const stale = reviewed !== undefined && reviewed !== version;
  const change = (moveId: string, rows: Entry[]) => {
    if (!reviewed) setReviewed(version);
    setEdits({ ...edits, [moveId]: rows });
    request.clear();
  };
  const check = () =>
    request.submit(
      "operations.reserve",
      (requestId) => reserve({ ...args, requestId }),
      (result) => {
        setReviewed(
          Object.keys(edits).length
            ? JSON.stringify([result.version, op.balances])
            : undefined,
        );
        request.setMessage(
          Object.keys(edits).length
            ? "已按当前可用量更新预占，保留已编辑的实绩"
            : "已按当前可用量更新预占",
        );
      },
      op.pickingId,
    );
  const submit = (remainder?: "create" | "cancel") => {
    if (isReturn) {
      request.submit(
        "returns.validate",
        (requestId) => reverse({ ...args, requestId }),
        () => request.setMessage("验证完成，库存与履约已更新"),
        op.pickingId,
      );
      return;
    }
    if (error) {
      request.setError(error);
      return;
    }
    if (remaining.length && !remainder) {
      request.clear();
      setBack(true);
      setReviewed(version);
      return;
    }
    request.submit(
      "operations.validate",
      (requestId) =>
        validate({ ...args, requestId, lines, balances, remainder }),
      (r) => {
        setBack(false);
        setEdits({});
        setReviewed(undefined);
        request.setMessage(
          r.backorderNo
            ? ["验证完成，已创建欠单 {no}", { no: r.backorderNo }]
            : "验证完成，库存与履约已更新",
        );
      },
      op.pickingId,
      remainder,
    );
  };
  const returnLine =
    ret &&
    op.lines.find((l) => l.details.some((d) => d.detailId === ret.detailId));
  const detail = returnLine?.details.find((d) => d.detailId === ret?.detailId);
  const asking = back && !done && !stale;
  return (
    <Panel
      title={op.no}
      description={
        (op.relation === "欠单" ? t("欠单") + " · " : "") + t(op.kind)
      }
      dialog={asking || !!detail}
    >
      <div className="between">
        {flow(op.from, op.to)}
        <Status s={op.status} />
      </div>
      <div className="between">
        <span>
          {t("来源单据")}{" "}
          {op.parent ? (
            <Link path={"/operations/" + op.parent.pickingId}>
              {op.parent.no}
            </Link>
          ) : (
            op.sourceNo || t("内部调拨")
          )}
        </span>
        {op.kind === "采购退货" &&
          (op.offset ? t("冲减已收") : t("不冲减已收"))}
      </div>
      {!done && execute && !isReturn && internal && (
        <Button
          loading={request.action === "operations.reserve"}
          disabled={request.busy}
          variant="outline"
          onClick={check}
        >
          {request.action !== "operations.reserve" && <RotateCcw />}
          {t("检查可用量并预占")}
        </Button>
      )}
      {op.lines.map((line) => {
        const { moveId, unit, skuId, tracking } = line;
        const rows = entries(line, edits),
          tr = t(tracks[tracking]);
        const onHand = op.balances
          .filter((b) => b.skuId === skuId)
          .reduce((n, b) => add(n, b.onHand), "0");
        const gap = sub(line.demand, line.reserved);
        return (
          <section key={moveId}>
            <div className="between">
              <Product sku={line} />
              <Badge variant="secondary">
                {line.productKind === "physical" ? t("不计库存") : tr}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <span>
                {done ? t("完成") : t("需求")}{" "}
                <b>
                  {done ? line.actual : line.demand} {unit}
                </b>
              </span>
              {!done && internal && line.productKind === "stock" && (
                <>
                  <span>
                    {t("预占")} <b>{line.reserved}</b>
                  </span>
                  <span>
                    {t("在手")} <b>{onHand}</b>
                  </span>
                  {positive(gap) && (
                    <span className="warn">
                      {t("缺")} {gap} {unit}
                    </span>
                  )}
                </>
              )}
            </div>
            {done || isReturn || !execute ? (
              line.details.map((d) => {
                const detailId = d.detailId;
                return (
                  <div className="between" key={detailId ?? moveId}>
                    <span>
                      {d.trackingCode || t("实绩")}　{d.qty} {unit}
                    </span>
                    {done && execute && detailId && positive(d.returnable) && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          request.clear();
                          setRet({ detailId, qty: "", offset: true });
                        }}
                      >
                        {t("创建退货单")}
                      </Button>
                    )}
                  </div>
                );
              })
            ) : (
              <>
                {rows.map((d, j) => {
                  const patch = (value: Partial<Entry>) =>
                    change(
                      moveId,
                      rows.map((row, k) =>
                        k === j ? { ...row, ...value } : row,
                      ),
                    );
                  return (
                    <div
                      className="flex items-end gap-2 [&>label]:flex-1"
                      key={j}
                    >
                      {tracking !== "none" && (
                        <Field name={tr}>
                          <Input
                            aria-label={tr}
                            value={d.trackingCode ?? ""}
                            placeholder={
                              tracking === "lot"
                                ? t("填写批号")
                                : t("每件一个编号")
                            }
                            onChange={(e) =>
                              patch({ trackingCode: e.target.value })
                            }
                          />
                        </Field>
                      )}
                      <Field
                        name={
                          op.kind === "收货"
                            ? t("实收量")
                            : op.kind === "发货"
                              ? t("实发量")
                              : t("实际数量")
                        }
                      >
                        <Num
                          label={t("实际数量")}
                          v={d.qty}
                          set={(qty) => patch({ qty })}
                        />
                      </Field>
                      {rows.length > 1 && (
                        <Button
                          variant="ghost"
                          size="icon"
                          title={t("移除明细")}
                          onClick={() =>
                            change(
                              moveId,
                              rows.filter((_, k) => k !== j),
                            )
                          }
                        >
                          <Trash2 />
                        </Button>
                      )}
                    </div>
                  );
                })}
                {tracking !== "none" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="self-start"
                    onClick={() =>
                      change(moveId, [
                        ...rows,
                        {
                          trackingCode: "",
                          qty: tracking === "serial" ? "1" : "",
                        },
                      ])
                    }
                  >
                    <Plus />
                    {t("添加{tracking}明细", { tracking: tr })}
                  </Button>
                )}
              </>
            )}
            {done && edits[moveId] && stale && (
              <Notice kind="warn">
                {t("作业已由其他人完成。原输入")}{" "}
                {edits[moveId]
                  .map((e) => [e.trackingCode, e.qty || "0", unit].join(" "))
                  .join(t("、"))}
              </Notice>
            )}
          </section>
        );
      })}
      {!done &&
        warnings.map(({ name, after, unit }, i) => (
          <Notice key={i} kind="warn">
            {t(
              "{name} 实发超过在手量，验证后{from}该商品结存为 {after} {unit}。",
              { name, from: op.from, after, unit },
            )}
          </Notice>
        ))}
      {op.children.map((job) => (
        <div className="between" key={job.pickingId}>
          <Link path={"/operations/" + job.pickingId}>
            {(job.relation === "欠单" ? t("欠单") : t(job.kind)) +
              " · " +
              job.no}
          </Link>
          <Status s={job.status} />
        </div>
      ))}
      {stale && !done && (
        <Notice kind="warn">
          {t("作业或库存底数已变化。已保留原输入，请核对最新预占和在手量。")}{" "}
          <Button
            variant="outline"
            onClick={() => {
              setReviewed(version);
              setBack(false);
              request.clear();
            }}
          >
            {t("已核对最新数据")}
          </Button>
        </Notice>
      )}
      {!done && execute && (
        <Actions
          label={t("验证{kind}", { kind: t(isReturn ? "退货" : op.kind) })}
          loading={
            request.action === "operations.validate" ||
            request.action === "returns.validate"
          }
          disabled={stale}
          submit={() => submit()}
        />
      )}
      {asking && (
        <BackorderDialog
          no={op.no}
          rows={remaining}
          close={() => {
            setBack(false);
            request.clear();
          }}
          validate={submit}
        />
      )}
      {ret && returnLine && detail && (
        <ReturnDialog
          no={op.no}
          pickingId={op.pickingId}
          version={op.version}
          from={op.from}
          to={op.to}
          name={productName(returnLine) + "　" + (detail.trackingCode ?? "")}
          unit={returnLine.unit}
          left={detail.returnable}
          purchase={op.kind === "收货"}
          draft={ret}
          change={(d) => {
            request.clear();
            setRet(d);
          }}
          close={() => {
            request.clear();
            setRet(undefined);
          }}
        />
      )}
    </Panel>
  );
}
