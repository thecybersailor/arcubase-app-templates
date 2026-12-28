import { useI18n } from "./i18n";
import { Button } from "./components/ui/button";
import {
  Table as DataTable,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "./components/ui/table";
import { Input } from "./components/ui/input";
import { SelectField, Choice } from "./components/select-field";
import { DateField } from "./components/date-field";
import { Label } from "./components/ui/label";
import { useEffect, useState } from "react";
import { GripVertical, Trash2, ArrowUp, ArrowDown } from "lucide-react";
import { mul } from "../arcubase/lib/decimal";
import type { Snapshot, Doc } from "./types";
import { byId, date, time } from "./ui";
export type Step = {
  processId: string;
  reportRatio: string;
  planQty?: string;
  planStart?: number;
  planEnd?: number;
  defaultLineId?: string;
  stdMinutesPerUnit?: string;
  subRoutingId?: string;
};
export function routeSteps(d: Snapshot, id?: string): Step[] {
  return d.routingSteps
    .filter((s) => s.routingId === id)
    .sort((a, b) => a.seq - b.seq)
    .map(
      ({
        processId,
        reportRatio,
        defaultLineId,
        stdMinutesPerUnit,
        subRoutingId,
      }) => ({
        processId,
        reportRatio,
        defaultLineId,
        stdMinutesPerUnit,
        subRoutingId,
      }),
    );
}
export default function RouteEditor({
  data: d,
  itemId,
  planQty,
  steps,
  onChange,
  editing,
}: {
  data: Snapshot;
  itemId: string;
  planQty: string;
  steps: Step[];
  onChange: (s: Step[]) => void;
  editing?: string;
}) {
  const { t: tr } = useI18n();

  const [mode, setMode] = useState(""),
    [selected, setSelected] = useState<string[]>([]);
  const route = byId(d.items, itemId)?.defaultRoutingId;
  useEffect(() => {
    if (itemId) onChange(routeSteps(d, route));
  }, [itemId]);
  const patch = (i: number, p: Partial<Step>) =>
    onChange(steps.map((s, j) => (j === i ? { ...s, ...p } : s)));
  function move(i: number, j: number) {
    if (i < 0 || i >= steps.length || j < 0 || j >= steps.length) return;
    const list = [...steps];
    list.splice(j, 0, ...list.splice(i, 1));
    onChange(list);
  }
  const choose = (id: string) => {
    const sub = mode === "sub";
    const list = routeSteps(d, id);
    onChange(
      sub ? [...steps, ...list.map((s) => ({ ...s, subRoutingId: id }))] : list,
    );
    setMode("");
  };
  return (
    <div className="stack" style={{ minWidth: 0 }}>
      <div className="toolbar">
        <b>
          {tr("工艺路线 ·")} {steps.length} {tr("道工序")}
        </b>
        {[
          ["pick", tr("从工序中选择")],
          ["route", tr("从模板中选择")],
          ["sub", tr("添加子工艺路线")],
        ].map(([k, label]) => (
          <Button
            variant="outline"
            key={k}
            type="button"
            onClick={() => setMode(mode === k ? "" : k)}
          >
            {label}
          </Button>
        ))}
      </div>
      {mode === "pick" && (
        <div className="toolbar">
          {d.processes.map((p) => (
            <Button
              variant="outline"
              type="button"
              key={p._id}
              aria-pressed={selected.includes(p._id)}
              className={selected.includes(p._id) ? "primary" : ""}
              onClick={() =>
                setSelected(
                  selected.includes(p._id)
                    ? selected.filter((x) => x !== p._id)
                    : [...selected, p._id],
                )
              }
            >
              {p.name}
            </Button>
          ))}
          <Button
            variant="outline"
            type="button"
            disabled={!selected.length}
            onClick={() => {
              onChange([
                ...steps,
                ...selected.map((processId) => ({
                  processId,
                  reportRatio: byId(d.processes, processId)!.reportRatio,
                })),
              ]);
              setMode("");
              setSelected([]);
            }}
          >
            {tr("追加所选工序")}
          </Button>
        </div>
      )}
      {mode && mode !== "pick" && (
        <div className="toolbar">
          {d.routings
            .filter(
              (r) =>
                r._id !== editing &&
                (mode !== "sub" ||
                  !routeSteps(d, r._id).some((x) => x.subRoutingId)),
            )
            .map((r) => (
              <Button
                variant="outline"
                type="button"
                key={r._id}
                onClick={() => choose(r._id)}
              >
                {r.name}
              </Button>
            ))}
        </div>
      )}
      <DataTable>
        <TableHeader>
          <TableRow>
            <TableHead>{tr("顺序 / 工序")}</TableHead>
            <TableHead>{tr("报工数配比")}</TableHead>
            {itemId && <TableHead>{tr("计划数")}</TableHead>}
            <TableHead>{tr("默认机台")}</TableHead>
            {itemId ? (
              <>
                <TableHead>{tr("计划开始")}</TableHead>
                <TableHead>{tr("计划结束")}</TableHead>
              </>
            ) : (
              <TableHead>{tr("标准分钟 / 件")}</TableHead>
            )}
            <TableHead>{tr("调整")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {steps.map((s, i) => (
            <TableRow
              key={i}
              draggable
              onDragStart={(e) =>
                e.dataTransfer.setData("text/plain", String(i))
              }
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                move(Number(e.dataTransfer.getData("text/plain")), i);
              }}
            >
              <TableCell>
                <span className="toolbar">
                  <GripVertical size={15} />
                  {i + 1} {byId(d.processes, s.processId)?.name}
                </span>
                {s.subRoutingId && (
                  <small>{byId(d.routings, s.subRoutingId)?.name}</small>
                )}
              </TableCell>
              <TableCell>
                <Input
                  aria-label={tr("报工数配比")}
                  style={{ width: 76 }}
                  type="number"
                  step="any"
                  min="0"
                  required
                  value={s.reportRatio}
                  onChange={(e) =>
                    patch(i, {
                      reportRatio: e.target.value,
                      planQty: undefined,
                    })
                  }
                />
              </TableCell>
              {itemId && (
                <TableCell>
                  <Input
                    aria-label={tr("工序计划数")}
                    style={{ width: 86 }}
                    type="number"
                    step="any"
                    min="0"
                    value={
                      s.planQty ??
                      ([s.reportRatio, planQty].every((v) =>
                        /^\d+(\.\d+)?$/.test(v),
                      )
                        ? mul(planQty, s.reportRatio)
                        : "")
                    }
                    onChange={(e) =>
                      patch(i, { planQty: e.target.value || undefined })
                    }
                  />
                </TableCell>
              )}
              <TableCell>
                <SelectField
                  aria-label={tr("默认机台")}
                  value={s.defaultLineId ?? ""}
                  onValueChange={(next) =>
                    patch(i, { defaultLineId: next || undefined })
                  }
                >
                  <Choice value="">{tr("待分配")}</Choice>
                  {d.lines.map((l) => (
                    <Choice key={l._id} value={l._id}>
                      {l.name}
                    </Choice>
                  ))}
                </SelectField>
              </TableCell>
              {itemId ? (
                (["planStart", "planEnd"] as const).map((key) => (
                  <TableCell key={key}>
                    <DateField
                      aria-label={
                        key === "planStart" ? tr("计划开始") : tr("计划结束")
                      }
                      type="datetime-local"
                      value={s[key] ? date(s[key]).replace(" ", "T") : ""}
                      onValueChange={(next) => patch(i, { [key]: time(next) })}
                    />
                  </TableCell>
                ))
              ) : (
                <TableCell>
                  <Input
                    aria-label={tr("标准分钟")}
                    type="number"
                    min="0"
                    step="any"
                    value={s.stdMinutesPerUnit ?? "1"}
                    onChange={(e) =>
                      patch(i, { stdMinutesPerUnit: e.target.value })
                    }
                  />
                </TableCell>
              )}
              <TableCell>
                {[
                  [-1, ArrowUp],
                  [1, ArrowDown],
                  [0, Trash2],
                ].map(([offset, Icon]) => {
                  const Glyph = Icon as typeof ArrowUp;
                  return (
                    <Button
                      variant="outline"
                      type="button"
                      key={String(offset)}
                      aria-label={
                        offset === 0
                          ? tr("移除工序")
                          : offset === 1
                            ? tr("下移")
                            : tr("上移")
                      }
                      onClick={() =>
                        offset
                          ? move(i, i + Number(offset))
                          : onChange(steps.filter((_, j) => j !== i))
                      }
                    >
                      <Glyph size={14} />
                    </Button>
                  );
                })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </DataTable>
    </div>
  );
}
type Answer = { name: string; value: string };
export function Capture({
  op,
  values,
  onChange,
}: {
  op: Doc<"workOrderOperations">;
  values: Answer[];
  onChange: (v: Answer[]) => void;
}) {
  const { t: tr } = useI18n();

  return (
    <>
      {op.fields?.map((f) => {
        const props = {
          required: f.required,
          value: values.find((v) => v.name === f.name)?.value ?? "",
          onValueChange: (next: string) =>
            onChange([
              ...values.filter((v) => v.name !== f.name),
              { name: f.name, value: next },
            ]),
        };
        return (
          <Label key={f.name}>
            {f.name}
            {f.required ? " *" : ""}
            {f.kind === "choice" ? (
              <SelectField {...props}>
                <Choice value="">{tr("请选择")}</Choice>
                {f.options.map((x) => (
                  <Choice key={x} value={x}>
                    {x}
                  </Choice>
                ))}
              </SelectField>
            ) : f.kind === "time" ? (
              <DateField type="datetime-local" {...props} />
            ) : (
              <Input
                type={f.kind}
                step="any"
                required={props.required}
                value={props.value}
                onChange={(e) => props.onValueChange(e.target.value)}
              />
            )}
          </Label>
        );
      })}
    </>
  );
}
