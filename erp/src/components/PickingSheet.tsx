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
  status,
  flow,
  productName,
  tracks,
} from "./Records.js";
import { Supply, skuChoices } from "./Supply.js";
import { BackorderDialog } from "./BackorderDialog.js";
import { ReturnDialog, type ReturnDraft } from "./ReturnDialog.js";

function Transfer() {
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
      <Notice>缺少{options.missing.join("、")}，暂时无法创建调拨单。</Notice>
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
      (r) => go("/operations/" + r.pickingId, "已保存 " + r.no),
    );
  }
  return (
    <>
      <div className="pair">
        <Field name="来源仓库">
          <Pick
            list={warehouses}
            label="来源仓库"
            v={fromWarehouseId}
            set={setFrom}
          />
        </Field>
        <Field name="目标仓库">
          <Pick
            list={warehouses}
            label="目标仓库"
            v={toWarehouseId}
            set={setTo}
          />
        </Field>
      </div>
      <Field name="调拨商品">
        <Pick
          label="调拨商品"
          list={skuChoices(options)}
          v={sku.skuId}
          set={setSkuId}
        />
      </Field>
      <Field name={"需求量（" + sku.unit + "）"}>
        <Num label="需求量" v={qty} set={setQty} />
      </Field>
      <Supply sku={sku} warehouseId={fromWarehouseId} qty={qty} />
      <Actions label="创建调拨单" submit={save} />
    </>
  );
}

export function PickingSheet() {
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
      <Panel title="新建内部调拨">
        <Transfer />
      </Panel>
    );
  const op = state.data;
  if (!op)
    return (
      <Panel title="作业详情">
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
          "已按当前可用量更新预占" +
            (Object.keys(edits).length ? "，保留已编辑的实绩" : ""),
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
            ? "验证完成，已创建欠单 " + r.backorderNo
            : "验证完成，库存与履约已更新",
        );
      },
      op.pickingId,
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
      description={(op.relation === "欠单" ? "欠单 · " : "") + op.kind}
      dialog={asking || !!detail}
    >
      <div className="between">
        {flow(op.from, op.to)}
        {status(op.status)}
      </div>
      <div className="between">
        <span>
          来源单据　
          {op.parent ? (
            <Link path={"/operations/" + op.parent.pickingId}>
              {op.parent.no}
            </Link>
          ) : (
            op.sourceNo || "内部调拨"
          )}
        </span>
        {op.kind === "采购退货" && (op.offset ? "冲减已收" : "不冲减已收")}
      </div>
      {!done && execute && !isReturn && internal && (
        <Button variant="outline" onClick={check}>
          <RotateCcw />
          检查可用量并预占
        </Button>
      )}
      {op.lines.map((line) => {
        const { moveId, unit, skuId, tracking } = line;
        const rows = entries(line, edits),
          tr = tracks[tracking];
        const onHand = op.balances
          .filter((b) => b.skuId === skuId)
          .reduce((n, b) => add(n, b.onHand), "0");
        const gap = sub(line.demand, line.reserved);
        return (
          <section key={moveId}>
            <div className="between">
              <Product sku={line} />
              <Badge variant="secondary">
                {line.productKind === "physical" ? "不计库存" : tr}
              </Badge>
            </div>
            <div className="flex flex-wrap gap-5 text-sm">
              <span>
                {done ? "完成" : "需求"}{" "}
                <b>
                  {done ? line.actual : line.demand} {unit}
                </b>
              </span>
              {!done && internal && line.productKind === "stock" && (
                <>
                  <span>
                    预占 <b>{line.reserved}</b>
                  </span>
                  <span>
                    在手 <b>{onHand}</b>
                  </span>
                  {positive(gap) && (
                    <span className="warn">
                      缺 {gap} {unit}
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
                      {d.trackingCode || "实绩"}　{d.qty} {unit}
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
                        创建退货单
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
                              tracking === "lot" ? "填写批号" : "每件一个编号"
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
                            ? "实收量"
                            : op.kind === "发货"
                              ? "实发量"
                              : "实际数量"
                        }
                      >
                        <Num
                          label="实际数量"
                          v={d.qty}
                          set={(qty) => patch({ qty })}
                        />
                      </Field>
                      {rows.length > 1 && (
                        <Button
                          variant="ghost"
                          size="icon"
                          title="移除明细"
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
                    添加{tr}明细
                  </Button>
                )}
              </>
            )}
            {done && edits[moveId] && stale && (
              <Notice kind="warn">
                作业已由其他人完成。原输入{" "}
                {edits[moveId]
                  .map((e) => [e.trackingCode, e.qty || "0", unit].join(" "))
                  .join("、")}
              </Notice>
            )}
          </section>
        );
      })}
      {!done &&
        warnings.map(({ name, after, unit }, i) => (
          <Notice key={i} kind="warn">
            {name} 实发超过在手量，验证后{op.from}该商品结存为 {after} {unit}。
          </Notice>
        ))}
      {op.children.map((t) => (
        <div className="between" key={t.pickingId}>
          <Link path={"/operations/" + t.pickingId}>
            {(t.relation === "欠单" ? "欠单" : t.kind) + " · " + t.no}
          </Link>
          {status(t.status)}
        </div>
      ))}
      {stale && !done && (
        <Notice kind="warn">
          作业或库存底数已变化。已保留原输入，请核对最新预占和在手量。
          <Button
            variant="outline"
            onClick={() => {
              setReviewed(version);
              setBack(false);
              request.clear();
            }}
          >
            已核对最新数据
          </Button>
        </Notice>
      )}
      {!done && execute && (
        <Actions
          label={"验证" + (isReturn ? "退货" : op.kind)}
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
