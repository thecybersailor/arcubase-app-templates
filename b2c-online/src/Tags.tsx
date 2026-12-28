import { useId, useState } from "react";
import { ArrowLeft, Plus, Tag, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { TableCell, TableRow } from "@/components/ui/table";
import { api } from "../arcubase/_generated/api";
import { useI18n } from "./i18n";
import { queryParam, setParam } from "./navigation";
import { Action, List, type Context, type Snapshot } from "./ui";

const systems = {
  products: "Products",
  orders: "Orders",
  customers: "Customers",
  tickets: "Tickets",
};
type System = keyof typeof systems;
type TagEntry = NonNullable<Snapshot["tagSystems"]>[System][number];
type Source = { data: Snapshot; system: System };

export function matchesTags(tags?: string[]) {
  const tag = queryParam("tag");
  return !tag || !!tags?.includes(tag);
}

export function TagFilter({ data, system }: Source) {
  const { t } = useI18n();
  const entries = data.tagSystems?.[system];
  if (!entries) return null;
  const selected = queryParam("tag");
  return (
    <NativeSelect
      aria-label={t("Filter by tag")}
      value={selected}
      onChange={(e) => setParam("tag", e.target.value)}
    >
      <NativeSelectOption value="">{t("All tags")}</NativeSelectOption>
      {selected && !entries.some((entry) => entry.name === selected) && (
        <NativeSelectOption value={selected}>{selected}</NativeSelectOption>
      )}
      {entries.map(({ id, name }) => (
        <NativeSelectOption key={id} value={name}>
          {name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

type Fields = Source & { tags?: string[]; onChange: (tags: string[]) => void };
function TagFields({ data, system, tags = [], onChange }: Fields) {
  const { t } = useI18n();
  const choices = useId();
  const [draft, setDraft] = useState("");
  const name = draft.trim();
  function add() {
    if (name && !tags.includes(name)) onChange([...tags, name]);
    setDraft("");
  }
  return (
    <Field>
      <FieldLabel htmlFor={choices + "-name"}>{t("Tags")}</FieldLabel>
      <div className="flex flex-wrap gap-1">
        {tags.map((tag, index) => (
          <Badge variant="secondary" key={tag} className="max-w-full">
            {index > 0 && (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={t("Move {tag} earlier", { tag })}
                onClick={() => {
                  const next = [...tags];
                  next.splice(index, 1);
                  next.splice(index - 1, 0, tag);
                  onChange(next);
                }}
              >
                <ArrowLeft />
              </Button>
            )}
            <span className="truncate">{tag}</span>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("Remove {tag}", { tag })}
              onClick={() => onChange(tags.filter((item) => item !== tag))}
            >
              <X />
            </Button>
          </Badge>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Input
          id={choices + "-name"}
          list={choices}
          placeholder={t("Choose or enter a tag")}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add();
            }
          }}
        />
        <datalist id={choices}>
          {data.tagSystems?.[system]
            .filter((entry) => !tags.includes(entry.name))
            .map((entry) => <option key={entry.id} value={entry.name} />)}
        </datalist>
        <Button type="button" variant="outline" disabled={!name} onClick={add}>
          <Plus />
          {t("Add tag")}
        </Button>
      </div>
    </Field>
  );
}

type Editor =
  | Fields
  | (Source & { tags?: string[]; ids: string[]; run: Context["run"] });
export function TagEditor(props: Editor) {
  const { data, system, tags = [] } = props;
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  if ("onChange" in props) return <TagFields {...props} />;
  if (!data.tagSystems) return null;
  const { ids, run } = props;
  const bulk = props.tags === undefined && ids.length > 1;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {tags.map((tag) => (
        <Badge key={tag} variant="secondary">
          {tag}
        </Badge>
      ))}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          setSelected([...tags]);
          setOpen(value);
        }}
      >
        <DialogTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!ids.length}
          >
            <Tag />
            {t("Edit tags")}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Edit tags")}</DialogTitle>
            <DialogDescription>
              {t("Selected records: {count}", { count: ids.length })}
            </DialogDescription>
          </DialogHeader>
          <Action
            label="Save tags"
            submit={async (value) => {
              const mode = value("mode");
              await run(api.labels.assign, {
                system,
                ids,
                mode: mode === "add" || mode === "remove" ? mode : "set",
                tags: selected,
              });
              setOpen(false);
            }}
          >
            {bulk && (
              <NativeSelect name="mode" aria-label={t("Tag action")}>
                <NativeSelectOption value="add">
                  {t("Add tags")}
                </NativeSelectOption>
                <NativeSelectOption value="remove">
                  {t("Remove tags")}
                </NativeSelectOption>
                <NativeSelectOption value="set">
                  {t("Replace all tags")}
                </NativeSelectOption>
              </NativeSelect>
            )}
            <TagFields
              data={data}
              system={system}
              tags={selected}
              onChange={setSelected}
            />
          </Action>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function Tags({ data, run }: Context) {
  const { t } = useI18n();
  const [system, setSystem] = useState<System>("products");
  const [edit, setEdit] = useState<{ entry?: TagEntry; deleting?: boolean }>();
  const title = edit?.deleting
    ? "Delete tag"
    : edit?.entry
      ? "Rename tag"
      : "Create tag";
  if (!data.tagSystems) return null;
  return (
    <>
      <List
        name="tags"
        rows={data.tagSystems[system]}
        terms={(row) => row.name}
        headers={["Tag name", "Usage count", "Actions"]}
        sorts={{
          "Tag name": (row) => row.name,
          "Usage count": (row) => row.usageCount,
        }}
        render={(entry) => (
          <TableRow key={entry.id}>
            <TableCell>{entry.name}</TableCell>
            <TableCell>{entry.usageCount}</TableCell>
            <TableCell>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setEdit({ entry })}
              >
                {t("Rename tag")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive"
                onClick={() => setEdit({ entry, deleting: true })}
              >
                {t("Delete tag")}
              </Button>
            </TableCell>
          </TableRow>
        )}
      >
        <NativeSelect
          aria-label={t("Tag system")}
          value={system}
          onChange={(e) => setSystem(e.target.value as System)}
        >
          {Object.entries(systems).map(([value, label]) => (
            <NativeSelectOption key={value} value={value}>
              {t(label)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button onClick={() => setEdit({})}>
          <Plus />
          {t("Create tag")}
        </Button>
      </List>
      <Dialog
        open={!!edit}
        onOpenChange={(open) => {
          if (!open) setEdit(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(title)}</DialogTitle>
            <DialogDescription>
              {edit?.deleting && edit.entry
                ? t("Delete “{name}” and remove it from {count} records?", {
                    name: edit.entry.name,
                    count: edit.entry.usageCount,
                  })
                : t(systems[system])}
            </DialogDescription>
          </DialogHeader>
          <Action
            label={title}
            danger={edit?.deleting}
            submit={async (value) => {
              const name = value("name");
              if (!edit?.entry) await run(api.labels.create, { system, name });
              else if (edit.deleting)
                await run(api.labels.deleteTag, { system, id: edit.entry.id });
              else
                await run(api.labels.rename, {
                  system,
                  id: edit.entry.id,
                  name,
                });
              setEdit(undefined);
            }}
          >
            {!edit?.deleting && (
              <Field>
                <FieldLabel htmlFor="tag-name">{t("Tag name")}</FieldLabel>
                <Input
                  required
                  id="tag-name"
                  name="name"
                  defaultValue={edit?.entry?.name}
                />
              </Field>
            )}
          </Action>
        </DialogContent>
      </Dialog>
    </>
  );
}
