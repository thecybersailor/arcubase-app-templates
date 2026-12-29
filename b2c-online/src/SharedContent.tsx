import { usePendingAction } from "./feedback";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { TableCell, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { FieldError } from "@/components/ui/field";
import { api } from "../arcubase/_generated/api";
import { useI18n } from "./i18n";
import { productHref, useUnsavedChanges, goBack } from "./navigation";
import { Choice, Repeat, Text } from "./ProductFields";
import {
  Action,
  DetailHeader,
  List,
  Photo,
  type Context,
  type Snapshot,
  type Doc,
} from "./ui";

type Entry = Doc<"sharedContents">;
function references(data: Snapshot, id: string) {
  return data.products.filter((p) =>
    p.details?.sharedContent?.some((ref) => ref.contentId === id),
  );
}

export function ContentList({ data }: { data: Snapshot }) {
  const { t } = useI18n();
  return (
    <div className="mb-5 grid gap-3">
      <h2>{t("Shared content")}</h2>
      <List
        name="shared content"
        rows={data.sharedContents}
        headers={["Content title", "Translations", "Referenced by"]}
        terms={(r) =>
          [
            r.title,
            r.content,
            ...(r.translations ?? []).map((x) => x.title),
          ].join(" ")
        }
        sorts={{ "Content title": (r) => r.title }}
        render={(r) => (
          <TableRow key={r._id}>
            <TableCell>
              <a
                className="link"
                href={"#Content/" + encodeURIComponent(r._id)}
              >
                {r.title}
              </a>
            </TableCell>
            <TableCell>
              {r.translations?.map((x) => x.locale).join(", ") || "—"}
            </TableCell>
            <TableCell>{references(data, r._id).length}</TableCell>
          </TableRow>
        )}
      />
    </div>
  );
}

export function ContentDetail({ data, id, run }: Context & { id: string }) {
  const { t, errorText } = useI18n();
  const entry = data.sharedContents.find((r) => r._id === id);
  const linked = references(data, id);
  const [title, setTitle] = useState(entry?.title ?? "");
  const [content, setContent] = useState(entry?.content ?? "");
  const [translations, setTranslations] = useState<
    NonNullable<Entry["translations"]>
  >(entry?.translations ?? []);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const { busy, pending, begin, finish } = usePendingAction();
  const dirty =
    title !== (entry?.title ?? "") ||
    content !== (entry?.content ?? "") ||
    JSON.stringify(translations) !== JSON.stringify(entry?.translations ?? []);
  useUnsavedChanges(!done && (dirty || busy));
  useEffect(() => {
    if (done) goBack("Content");
  }, [done]);
  if (data.role !== "manager" || (!entry && id !== "new"))
    return <DetailHeader parent="Content" title={t("Unavailable")} />;
  const heading = entry?.title ?? t("Add shared content");
  return (
    <div className="detail-page catalog-page">
      <DetailHeader parent="Content" title={heading}>
        {entry && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="outline"
                aria-busy={pending === "delete"}
                disabled={!!linked.length || busy}
              >
                {t("Delete")}
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t("Delete shared content?")}
                </AlertDialogTitle>
                <AlertDialogDescription>{entry.title}</AlertDialogDescription>
              </AlertDialogHeader>
              {error && <FieldError>{error}</FieldError>}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>
                  {t("Keep editing")}
                </AlertDialogCancel>
                <AlertDialogAction
                  aria-busy={pending === "delete"}
                  disabled={busy}
                  onClick={async (event) => {
                    event.preventDefault();
                    if (!begin("delete")) return;
                    setError("");
                    try {
                      await run(api.admin.deleteContent, {
                        contentId: entry._id,
                      });
                      setDone(true);
                    } catch (e) {
                      setError(
                        errorText(
                          e instanceof Error
                            ? e.message
                            : "Unable to save changes.",
                        ),
                      );
                    } finally {
                      finish();
                    }
                  }}
                >
                  {t("Delete")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </DetailHeader>
      {error && <FieldError>{error}</FieldError>}
      <div className="detail-grid">
        <div className="detail-main">
          <h1>{heading}</h1>
          <Card className="card">
            <Action
              label="Save"
              submit={async () => {
                if (!begin("save")) return;
                try {
                  await run(api.admin.saveContent, {
                    ...(entry ? { contentId: entry._id } : {}),
                    title,
                    content,
                    translations,
                  });
                  setDone(true);
                } finally {
                  finish();
                }
              }}
            >
              <Text label="Content title" value={title} change={setTitle} />
              <Text
                label="Content body"
                markdown
                value={content}
                change={setContent}
              />
              <Repeat
                rows={translations}
                change={setTranslations}
                empty={
                  translations.length < 2
                    ? {
                        locale: translations.some((x) => x.locale === "en")
                          ? "zh"
                          : "en",
                        title: "",
                        content: "",
                      }
                    : undefined
                }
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
                      label="Translated content"
                      markdown
                      value={x.content}
                      change={(content) => set({ ...x, content })}
                    />
                  </>
                )}
              </Repeat>
            </Action>
          </Card>
        </div>
        <aside className="detail-side">
          <Card className="card">
            <h2>
              {t("Referenced by")} · {linked.length}
            </h2>
            <small>
              {t(
                "Changes apply to all linked products. Unlink them before deleting.",
              )}
            </small>
            {linked.map((p) => (
              <a
                className="link flex items-center gap-2"
                key={p._id}
                href={productHref(p._id)}
              >
                <Photo product={p} />
                {p.title}
              </a>
            ))}
          </Card>
        </aside>
      </div>
    </div>
  );
}
