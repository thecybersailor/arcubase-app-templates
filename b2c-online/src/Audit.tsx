import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useI18n } from "./i18n";
import type { Context } from "./ui";

export function Audit({ data }: Context) {
  const { t, locale } = useI18n();
  const [query, search] = useState("");
  const actorName = (id?: string) =>
    data.staffMembers.find((s) => s._id === id)?.identity ?? id ?? "";
  const rows = (data.audit ?? []).filter((row) =>
    [
      actorName(row.actorId),
      row.action,
      t(row.action),
      row.summary,
      row.source,
      row.result,
      row.subjectId,
      row.requestId,
      ...row.targets.map((target) => target.targetId),
      row.details?.location,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <Card className="pad block border-0">
      <h2>{t("Last 100 changes")}</h2>
      <Input
        type="search"
        value={query}
        onChange={(e) => search(e.target.value)}
        aria-label={t("Search audit log")}
        placeholder={t("Search audit log")}
      />
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "Date",
              "Action",
              "Source",
              "Operator",
              "Target",
              "Before",
              "After",
              "Result",
            ].map((k) => (
              <TableHead key={k}>{t(k)}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const stock = row.action === "inventory.adjusted";
            const actor = data.staffMembers.find((s) => s._id === row.actorId);
            const target = stock
              ? row.summary + " · " + String(row.details?.location)
              : row.summary;
            return (
              <TableRow key={row._id}>
                <TableCell>
                  {new Date(row.createdAt).toLocaleString(locale)}
                </TableCell>
                <TableCell>
                  {t(
                    stock
                      ? "Inventory adjusted"
                      : row.action === "staff.changed"
                        ? "Staff access changed"
                        : row.action,
                  )}
                </TableCell>
                <TableCell>{t(row.source)}</TableCell>
                <TableCell>
                  {actor?.identity ?? row.actorId ?? t(row.actorType)}
                </TableCell>
                <TableCell>{target}</TableCell>
                <TableCell>{t(String(row.details?.before ?? "—"))}</TableCell>
                <TableCell>{t(String(row.details?.after ?? "—"))}</TableCell>
                <TableCell>{t(row.result)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {!rows.length && <p>{t("No changes yet")}</p>}
    </Card>
  );
}
