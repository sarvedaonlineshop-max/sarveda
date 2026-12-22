"use client";

import { useRef, useState } from "react";

import { adminImageFiles, uploadAdminImageFile } from "@/lib/admin-image-upload";

type UploadedImage = {
  url: string;
  altText: string;
};

type Props = {
  onUploaded: (images: UploadedImage[]) => void;
};

export function ProductImageBulkUpload({ onUploaded }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function uploadFiles(files: File[]) {
    const images = adminImageFiles(files);
    if (!images.length) {
      setError("Drop JPEG, PNG, WebP, or GIF images.");
      return;
    }
    setBusy(true);
    setError(null);
    const uploaded: UploadedImage[] = [];
    const failures: string[] = [];
    for (let i = 0; i < images.length; i++) {
      const file = images[i]!;
      setProgress(`Uploading ${i + 1} of ${images.length}…`);
      try {
        uploaded.push(await uploadAdminImageFile(file));
      } catch (e) {
        failures.push(e instanceof Error ? e.message : `${file.name} failed`);
      }
    }
    if (uploaded.length) onUploaded(uploaded);
    if (failures.length) setError(failures.join(" "));
    setProgress(null);
    setBusy(false);
    if (inputRef.current) inputRef.current.value = "";
  }

  return (
    <div
      className={`rounded-lg border border-dashed p-4 ${
        dragOver
          ? "border-amber-500 bg-amber-50 dark:bg-amber-950/30"
          : "border-[var(--admin-card-border,#e8e2d9)] bg-[var(--admin-input-bg,#faf9f7)]"
      }`}
      onDragEnter={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        void uploadFiles(Array.from(e.dataTransfer.files ?? []));
      }}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        multiple
        className="hidden"
        onChange={(e) => void uploadFiles(Array.from(e.target.files ?? []))}
      />
      <p className="text-sm font-semibold text-[var(--admin-text,#2c2420)]">Add several images</p>
      <p className="mt-1 text-xs text-[var(--admin-text-muted,#8a7060)]">
        Select multiple files, or drag and drop them here. JPEG, PNG, WebP or GIF · max 10MB each.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className="mt-3 rounded-md bg-amber-500 px-4 py-2 text-sm font-semibold text-stone-900 hover:bg-amber-400 disabled:opacity-60"
      >
        {busy ? progress || "Uploading…" : "Choose images"}
      </button>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
    </div>
  );
}
