import { uploadAdminMedia } from "@/lib/admin-api";

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

export function adminImageFiles(list: FileList | File[] | null | undefined): File[] {
  if (!list) return [];
  return Array.from(list).filter((file) => ALLOWED.has(file.type) || /\.(jpe?g|png|webp|gif)$/i.test(file.name));
}

export async function uploadAdminImageFile(file: File): Promise<{ url: string; altText: string }> {
  if (file.size > MAX_BYTES) {
    throw new Error(`${file.name} is larger than 10MB`);
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1]! : dataUrl;
  const { url } = await uploadAdminMedia({
    filename: file.name,
    contentType: file.type || "image/jpeg",
    base64,
    folder: "products"
  });
  return {
    url,
    altText: file.name.replace(/\.[^.]+$/, "").replace(/[-_]/g, " ")
  };
}
