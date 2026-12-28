import { upload } from "arcubase/browser";
import type { Context } from "../ui";
import type { Id } from "../../arcubase/_generated/dataModel";
import { api } from "../../arcubase/_generated/api";

export async function uploadMedia(
  run: Context["run"],
  file: File,
): Promise<{ url: string; storageId?: Id<"_storage"> }> {
  const baseUrl = import.meta.env.VITE_ARCUBASE_URL;
  if (!baseUrl) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 390000)
      throw Error("For the local demo use a smaller image or a media URL.");
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => resolve({ url: String(reader.result) });
      reader.readAsDataURL(file);
    });
  }
  const target = await run(api.admin.prepareMedia, {
    contentType: file.type,
    size: file.size,
  });
  const { storageId } = await upload(target, file, { baseUrl });
  const url = await run(api.admin.uploadedMedia, { storageId });
  return { url, storageId };
}
