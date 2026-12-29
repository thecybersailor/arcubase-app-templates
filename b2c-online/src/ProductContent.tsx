import { publicMediaUrl } from "./lib/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel } from "@/components/ui/field";
import { Check, Choice, Repeat, Text } from "./ProductFields";
import { useI18n } from "./i18n";
import { Disclosure, type Doc, type Snapshot, type Context } from "./ui";
import { parseValues, reorder, type Option } from "./productMatrix";
import { uploadMedia } from "./lib/productUpload";
import { Parameters } from "./VariantFields";

export type Details = NonNullable<Doc<"products">["details"]>;
type ContentProps = {
  details: Details;
  update: (changes: Partial<Details>) => void;
  options: Option[];
  data: Snapshot;
};

export function MediaFields({
  details,
  update,
  options,
  run,
  perform,
  uploading,
}: Omit<ContentProps, "data"> & {
  run: Context["run"];
  uploading: boolean;
  perform: (work: () => Promise<void>) => void;
}) {
  const { t } = useI18n();
  const media = details.media ?? [];
  const choices = options.flatMap((o) =>
    o.values.map((value) => ({ option: o.name, value })),
  );
  const items: [string, string][] = choices.map((c, i) => [
    String(i),
    c.option + " · " + c.value,
  ]);
  const selected = (x: { option?: string; value?: string }) => {
    const index = choices.findIndex(
      (c) => c.option === x.option && c.value === x.value,
    );
    return index === -1 ? "" : String(index);
  };
  const images = media
    .filter((x) => x.kind === "image")
    .map((x) => x.url)
    .filter(Boolean);
  return (
    <>
      <h2>{t("Product media")}</h2>
      <Field>
        <FieldLabel htmlFor="media-upload">
          {t("Upload images or videos")}
        </FieldLabel>
        <Input
          id="media-upload"
          disabled={uploading}
          aria-busy={uploading}
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length)
              perform(async () => {
                const next = media.slice();
                for (const file of files) {
                  const result = await uploadMedia(run, file);
                  next.push({
                    ...result,
                    kind: file.type.startsWith("video/") ? "video" : "image",
                    alt: "",
                  });
                  update({ media: next.slice() });
                }
              });
          }}
        />
      </Field>
      <Repeat
        rows={media}
        ordered
        change={(media) => update({ media })}
        add="Add media URL"
        empty={{ kind: "image", url: "", alt: "" }}
      >
        {(x, set, i) => (
          <>
            <div className="edit-actions">
              {x.url &&
                (x.kind === "image" ? (
                  <img
                    className="edit-preview"
                    src={publicMediaUrl(x.url)}
                    alt={x.alt}
                  />
                ) : (
                  <video
                    className="edit-preview"
                    controls
                    preload="metadata"
                    src={publicMediaUrl(x.url)}
                    poster={x.poster && publicMediaUrl(x.poster)}
                  />
                ))}
              {(x.kind === "image" || x.poster) &&
                (x ===
                (media[0]?.poster
                  ? media[0]
                  : media.find((m) => m.kind === "image")) ? (
                  <strong>{t("Cover image")}</strong>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => update({ media: reorder(media, i, 0) })}
                  >
                    {t("Set as cover")}
                  </Button>
                ))}
            </div>
            <div className="edit-grid">
              <Choice
                label="Media type"
                value={x.kind}
                items={[
                  ["image", t("Image")],
                  ["video", t("Video")],
                ]}
                change={(kind) =>
                  set({ ...x, kind, poster: undefined, storageId: undefined })
                }
              />
              <Text
                label={x.kind === "image" ? "Image URL" : "Video URL"}
                value={x.url}
                change={(url) => set({ ...x, url, storageId: undefined })}
              />
              <Text
                label="Alternative text"
                value={x.alt}
                change={(alt) => set({ ...x, alt })}
              />
              {x.kind === "video" && (
                <Text
                  label="Poster URL"
                  options={images}
                  value={x.poster}
                  change={(poster) => set({ ...x, poster })}
                />
              )}
              <Choice
                label="Show for"
                value={selected(x)}
                items={items}
                empty="All variants"
                change={(key) =>
                  set({
                    ...x,
                    ...(key === ""
                      ? { option: undefined, value: undefined }
                      : choices[Number(key)]),
                  })
                }
              />
            </div>
          </>
        )}
      </Repeat>
      <Disclosure label={t("Color and pattern swatches")}>
        <Repeat
          rows={details.swatches}
          change={(swatches) => update({ swatches })}
          add="Add swatch"
          empty={choices[0]}
        >
          {(x, set) => (
            <div className="edit-grid">
              <Choice
                label="Option value"
                value={selected(x)}
                items={items}
                change={(key) => set({ ...x, ...choices[Number(key)] })}
              />
              <Text
                label="Color code"
                value={x.color}
                hint="#993333"
                change={(color) => set({ ...x, color: color || undefined })}
              />
              <Text
                label="Swatch image"
                value={x.image}
                options={images}
                change={(image) => set({ ...x, image: image || undefined })}
              />
            </div>
          )}
        </Repeat>
        {!choices.length && <small>{t("Add option values first.")}</small>}
      </Disclosure>
    </>
  );
}

type Definition = Doc<"productCategories">["definitions"][number];
export type DefinitionDraft = Omit<Definition, "choices"> & { values: string };
export function definitionRows(rows: DefinitionDraft[]): Definition[] {
  return rows.map(({ values, ...x }) => ({
    ...x,
    choices: x.kind === "choice" ? parseValues(values) : undefined,
  }));
}

export function CategoryFields({
  data,
  details,
  update,
  definitions,
  edit,
  save,
  saving,
}: Omit<ContentProps, "options"> & {
  definitions: DefinitionDraft[];
  edit: (rows: DefinitionDraft[] | undefined) => void;
  save: () => void;
  saving: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      <Text
        label="Category path"
        value={details.category}
        hint={t("Clothing / T-shirts")}
        options={data.productCategories.map((c) => c.path)}
        change={(category) => {
          update({ category });
          edit(undefined);
        }}
      />
      <Disclosure label={t("Shared category definitions")}>
        <small>
          {t("Saving definitions applies to every product in this category.")}
        </small>
        <Repeat
          rows={definitions}
          ordered
          change={edit}
          empty={{ name: "", group: "", kind: "text", values: "" }}
          add="Add definition"
        >
          {(d, set) => (
            <div className="edit-grid">
              <Text
                label="Parameter"
                value={d.name}
                change={(name) => set({ ...d, name })}
              />
              <Text
                label="Parameter group"
                value={d.group}
                change={(group) => set({ ...d, group })}
              />
              <Choice
                label="Data type"
                value={d.kind}
                items={[
                  ["text", t("Text")],
                  ["number", t("Number")],
                  ["choice", t("Choice")],
                ]}
                change={(kind) => set({ ...d, kind })}
              />
              <Text
                label="Unit"
                value={d.unit}
                change={(unit) => set({ ...d, unit })}
              />
              {d.kind === "choice" && (
                <Text
                  label="Allowed values"
                  value={d.values}
                  change={(values) => set({ ...d, values })}
                />
              )}
            </div>
          )}
        </Repeat>
        <Button
          type="button"
          variant="secondary"
          aria-busy={saving}
          disabled={saving || !details.category?.trim()}
          onClick={save}
        >
          {t("Save category")}
        </Button>
      </Disclosure>
      <Disclosure label={t("Product parameters")}>
        <Parameters
          definitions={definitionRows(definitions)}
          rows={details.parameters ?? []}
          change={(parameters) => update({ parameters })}
        />
      </Disclosure>
    </>
  );
}

export function ProductContent({
  details,
  update,
  options,
  data,
  productId,
}: ContentProps & { productId?: string }) {
  const { t } = useI18n();
  const shared = details.sharedContent ?? [];
  const guide = shared.find((r) => r.placement === "sizeGuide");
  const blocks = shared.filter((r) => r.placement !== "sizeGuide");
  const entries = data.sharedContents;
  const others = data.products.filter((p) => p._id !== productId);
  const sources = options.flatMap((o) =>
    o.name
      ? [
          { source: o.name, option: undefined as string | undefined },
          ...o.values.map((source) => ({ source, option: o.name })),
        ]
      : [],
  );
  const related = details.relatedIds ?? [];
  return (
    <>
      <Disclosure label={t("Size guide and product sections")}>
        <a className="link" href="#Content">
          {t("Manage shared content")}
        </a>
        {entries.length > 0 && (
          <Choice
            label="Shared size guide"
            value={guide?.contentId}
            items={entries.map((r) => [r._id, r.title])}
            empty="Use product text"
            change={(id) => {
              const entry = entries.find((r) => r._id === id);
              update({
                sharedContent: entry
                  ? [
                      { placement: "sizeGuide", contentId: entry._id },
                      ...blocks,
                    ]
                  : blocks,
              });
            }}
          />
        )}
        {!guide && (
          <Text
            label="Size guide"
            markdown
            value={details.sizeGuide}
            change={(sizeGuide) => update({ sizeGuide })}
          />
        )}
        <Repeat
          rows={blocks}
          ordered
          change={(items) =>
            update({ sharedContent: guide ? [guide, ...items] : items })
          }
        >
          {(ref, set) => (
            <div className="edit-grid">
              <Choice
                label="Shared content"
                value={ref.contentId}
                items={entries.map((r) => [r._id, r.title])}
                change={(contentId) => set({ ...ref, contentId })}
              />
              <Choice
                label="Show in"
                value={ref.placement}
                items={[
                  ["section", t("Product section")],
                  ["guarantee", t("Guarantee")],
                ]}
                change={(placement) => set({ ...ref, placement })}
              />
            </div>
          )}
        </Repeat>
        {entries.length > 0 && (
          <Choice
            label="Add shared section or guarantee"
            empty="Choose content"
            items={entries.map((r) => [r._id, r.title])}
            change={(id) => {
              const entry = entries.find((r) => r._id === id);
              if (entry)
                update({
                  sharedContent: [
                    ...shared,
                    { placement: "section", contentId: entry._id },
                  ],
                });
            }}
          />
        )}
        <Repeat
          rows={details.sections}
          ordered
          change={(sections) => update({ sections })}
          empty={{ title: "", content: "" }}
          add="Add section"
        >
          {(x, set) => (
            <>
              <Text
                label="Section title"
                value={x.title}
                change={(title) => set({ ...x, title })}
              />
              <Text
                label="Section content"
                value={x.content}
                markdown
                change={(content) => set({ ...x, content })}
              />
              <Check
                label="Hidden"
                value={x.hidden}
                change={(hidden) => set({ ...x, hidden })}
              />
            </>
          )}
        </Repeat>
        <Repeat
          rows={details.guarantees}
          ordered
          change={(guarantees) => update({ guarantees })}
          empty={{ title: "", content: "" }}
          add="Add guarantee"
        >
          {(x, set) => (
            <>
              <Text
                label="Guarantee"
                value={x.title}
                change={(title) => set({ ...x, title })}
              />
              <Text
                label="Terms"
                value={x.content}
                multiline
                change={(content) => set({ ...x, content })}
              />
            </>
          )}
        </Repeat>
      </Disclosure>
      <Disclosure label={t("Translations")}>
        <Repeat
          rows={details.translations}
          change={(translations) => update({ translations })}
          empty={{
            locale: details.translations?.some((x) => x.locale === "en")
              ? "zh"
              : "en",
          }}
          add="Add translation"
        >
          {(x, set) => (
            <>
              <Choice
                label="Language"
                value={x.locale}
                items={[
                  ["en", "English"],
                  ["zh", "简体中文"],
                ]}
                change={(locale) => set({ ...x, locale })}
              />
              <Text
                label="Translated title"
                value={x.title}
                change={(title) => set({ ...x, title })}
              />
              <Text
                label="Translated subtitle"
                value={x.subtitle}
                change={(subtitle) => set({ ...x, subtitle })}
              />
              <Text
                label="Translated description"
                markdown
                value={x.description}
                change={(description) => set({ ...x, description })}
              />
              <Repeat
                rows={x.options}
                empty={sources.length ? { ...sources[0], text: "" } : undefined}
                add="Translate option"
                change={(options) => set({ ...x, options })}
              >
                {(o, change) => (
                  <div className="edit-grid">
                    <Choice
                      label="Original name or value"
                      value={String(
                        sources.findIndex(
                          (s) => s.source === o.source && s.option === o.option,
                        ),
                      )}
                      items={sources.map((s, i) => [
                        String(i),
                        s.option ? s.option + " · " + s.source : s.source,
                      ])}
                      change={(i) => change({ ...o, ...sources[Number(i)] })}
                    />
                    <Text
                      label="Translation"
                      value={o.text}
                      change={(text) => change({ ...o, text })}
                    />
                  </div>
                )}
              </Repeat>
            </>
          )}
        </Repeat>
      </Disclosure>
      <Disclosure label={t("Related and grouped products")}>
        <Repeat
          rows={related}
          ordered
          change={(relatedIds) => update({ relatedIds })}
        >
          {(id) => (
            <strong>
              {others.find((p) => p._id === id)?.title ??
                t("Unavailable product")}
            </strong>
          )}
        </Repeat>
        <Choice
          label="Add recommendation"
          empty="Choose a product"
          items={others
            .filter((p) => !related.includes(p._id))
            .map((p) => [p._id, p.title])}
          change={(id) => update({ relatedIds: [...related, id] })}
        />
        <div className="edit-grid">
          <Text
            label="Shared group key"
            value={details.group}
            options={[
              ...new Set(
                others.flatMap((p) =>
                  p.details?.group ? [p.details.group] : [],
                ),
              ),
            ]}
            change={(group) => update({ group })}
          />
          <Text
            label="Group option label"
            value={details.groupLabel}
            change={(groupLabel) => update({ groupLabel })}
          />
        </div>
      </Disclosure>
    </>
  );
}

export function Channels({
  details,
  update,
}: Pick<ContentProps, "details" | "update">) {
  const { t } = useI18n();
  return (
    <Disclosure label={t("Sales channels")}>
      <small>
        {t(
          "Online controls this store. Other channels require a connected publisher. Saving here only updates the listing request.",
        )}
      </small>
      <Repeat
        rows={details.channels}
        change={(channels) => update({ channels })}
        empty={{
          name: details.channels?.some((c) => c.name === "online")
            ? ""
            : "online",
          published: true,
        }}
        add="Add channel"
      >
        {(c, set) => (
          <>
            <Text
              label="Channel"
              value={c.name}
              change={(name) =>
                set(
                  name.trim().toLowerCase() === c.name.trim().toLowerCase()
                    ? { ...c, name }
                    : { name, published: c.published },
                )
              }
            />
            <Check
              label={
                c.name.trim().toLowerCase() === "online"
                  ? "Published"
                  : "Request publication"
              }
              value={c.published}
              change={(published) => set({ ...c, published })}
            />
            {c.name.trim() && c.name.trim().toLowerCase() !== "online" && (
              <>
                <Text
                  label="External product ID"
                  value={c.externalId}
                  change={(externalId) => set({ ...c, externalId })}
                />
                {c.error && (
                  <p role="alert">
                    {t("Sync error")} · {c.error}
                  </p>
                )}
              </>
            )}
          </>
        )}
      </Repeat>
    </Disclosure>
  );
}
