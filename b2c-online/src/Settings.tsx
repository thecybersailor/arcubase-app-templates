import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { api } from "../arcubase/_generated/api";
import { useI18n } from "./i18n";
import { Action, type Context, type Doc } from "./ui";

function Enabled({ id, active }: { id: string; active: boolean }) {
  const { t } = useI18n();
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} name="active" defaultChecked={active} />
      <FieldLabel htmlFor={id}>{t("Enabled")}</FieldLabel>
    </Field>
  );
}

function StaffForm({
  member,
  data,
  run,
}: Pick<Context, "data" | "run"> & { member?: Doc<"staffMembers"> }) {
  const { t } = useI18n();
  if (member && member._id === data.currentStaffId)
    return (
      <div className="grid gap-1">
        <strong className="break-all">
          {member.identity} · {t("Store manager")}
        </strong>
        <small>{t("Your access is managed by another manager.")}</small>
      </div>
    );
  const id = member?._id ?? "grant";
  return (
    <Action
      label={member ? "Save staff" : "Grant access"}
      submit={async (v) => {
        const identity = member?.identity ?? v("identity");
        if (!member && data.staffMembers.some((m) => m.identity === identity))
          throw Error("Edit the existing staff member below.");
        await run(api.admin.setStaff, {
          identity,
          role: v("role") === "manager" ? "manager" : "fulfillment",
          active: !member || !!v("active"),
        });
      }}
    >
      {member ? (
        <strong className="break-all">{member.identity}</strong>
      ) : (
        <Field>
          <FieldLabel htmlFor="staff-identity">
            {t("Token identifier")}
          </FieldLabel>
          <Input
            required
            id="staff-identity"
            name="identity"
            placeholder="ISSUER|SUBJECT"
          />
          <small>
            {t("Use the verified issuer and subject, separated by |.")}
          </small>
        </Field>
      )}
      <div className="pair">
        <Field>
          <FieldLabel htmlFor={id + "-role"}>{t("Role")}</FieldLabel>
          <NativeSelect
            id={id + "-role"}
            name="role"
            defaultValue={member?.role ?? "fulfillment"}
          >
            <NativeSelectOption value="fulfillment">
              {t("Fulfillment staff")}
            </NativeSelectOption>
            <NativeSelectOption value="manager">
              {t("Store manager")}
            </NativeSelectOption>
          </NativeSelect>
        </Field>
        {member && <Enabled id={id + "-active"} active={member.active} />}
      </div>
      <Field orientation="horizontal">
        <Checkbox id={id + "-confirm"} required />
        <FieldLabel htmlFor={id + "-confirm"}>
          {t("Confirm access change")}
        </FieldLabel>
      </Field>
    </Action>
  );
}

export function AccessSettings({ data, run }: Context) {
  const { t } = useI18n();
  if (data.role !== "manager") return null;
  return (
    <>
      <Card className="pad border-0">
        <h2>{t("Locations")}</h2>
        <a className="link" href="#Inventory">
          {t("Manage inventory")}
        </a>
        <small>
          {t(
            "Lower numbers are used first for fulfillment. Ties are sorted by location code.",
          )}
        </small>
        {[...data.locations]
          .sort(
            (a, b) =>
              Number(a.priority - b.priority) ||
              (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
          )
          .map((l) => (
            <Action
              key={JSON.stringify([
                l._id,
                l.name,
                l.active,
                String(l.priority),
              ])}
              label="Save location"
              submit={(v) =>
                run(api.admin.updateLocation, {
                  locationId: l._id,
                  name: v("name"),
                  priority: BigInt(v("priority")),
                  active: !!v("active"),
                })
              }
            >
              <strong>{l.code}</strong>
              <div className="pair">
                <Field>
                  <FieldLabel htmlFor={l._id + "-name"}>
                    {t("Location name")}
                  </FieldLabel>
                  <Input
                    id={l._id + "-name"}
                    name="name"
                    required
                    defaultValue={l.name}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={l._id + "-priority"}>
                    {t("Priority")}
                  </FieldLabel>
                  <Input
                    id={l._id + "-priority"}
                    name="priority"
                    type="number"
                    min="0"
                    step="1"
                    required
                    defaultValue={String(l.priority)}
                  />
                </Field>
              </div>
              <Enabled id={l._id + "-active"} active={l.active} />
            </Action>
          ))}
      </Card>
      <Card className="pad border-0">
        <h2>{t("Staff access")}</h2>
        <StaffForm data={data} run={run} />
        {data.staffMembers.map((member) => (
          <StaffForm
            key={JSON.stringify([member._id, member.role, member.active])}
            member={member}
            data={data}
            run={run}
          />
        ))}
      </Card>
    </>
  );
}
