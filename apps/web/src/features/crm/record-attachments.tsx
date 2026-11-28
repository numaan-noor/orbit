import { useState, type ChangeEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Paperclip, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

export type CrmAttachmentRecordType = "lead" | "contact" | "account" | "opportunity" | "ticket";
type Attachment = {
  id: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  created_at: string;
  uploaded_by: string;
};
const maxBytes = 15 * 1024 * 1024;

export function RecordAttachments({
  organisationId,
  recordType,
  recordId,
}: {
  organisationId: string;
  recordType: CrmAttachmentRecordType;
  recordId: string;
}) {
  const cache = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState("");
  const attachments = useQuery({
    queryKey: ["crm-attachments", organisationId, recordType, recordId],
    enabled: Boolean(supabase && organisationId && recordId),
    queryFn: async () => {
      if (!supabase) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_attachments")
        .select("*")
        .eq("organisation_id", organisationId)
        .eq("record_type", recordType)
        .eq("record_id", recordId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Attachment[];
    },
  });

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file || !supabase) return;
    if (file.size < 1 || file.size > maxBytes) {
      setErrorText("Choose a file smaller than 15 MB.");
      return;
    }
    setBusy(true);
    setErrorText("");
    const safeName =
      file.name
        .normalize("NFKC")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .slice(-120) || "attachment";
    const path = [organisationId, recordType, recordId, crypto.randomUUID() + "-" + safeName].join(
      "/",
    );
    const { error: storageError } = await supabase.storage
      .from("crm-attachments")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (storageError) {
      setErrorText(storageError.message);
      setBusy(false);
      return;
    }
    const { error: metadataError } = await supabase.from("crm_attachments").insert({
      organisation_id: organisationId,
      record_type: recordType,
      record_id: recordId,
      storage_path: path,
      file_name: file.name.slice(0, 255),
      content_type: file.type,
      file_size_bytes: file.size,
    });
    if (metadataError) {
      await supabase.storage.from("crm-attachments").remove([path]);
      setErrorText(metadataError.message);
    } else {
      await cache.invalidateQueries({
        queryKey: ["crm-attachments", organisationId, recordType, recordId],
      });
    }
    setBusy(false);
  }

  async function download(file: Attachment) {
    if (!supabase) return;
    setErrorText("");
    const { data, error } = await supabase.storage
      .from("crm-attachments")
      .createSignedUrl(file.storage_path, 60, { download: file.file_name });
    if (error) {
      setErrorText(error.message);
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = data.signedUrl;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.download = file.file_name;
    anchor.click();
  }

  const formatSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? Math.max(1, Math.round(bytes / 1024)) + " KB"
      : (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (
    <section className="mt-5 border-t border-slate-200 pt-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Attachments</h3>
          <p className="mt-1 text-xs text-slate-500">Private files · maximum 15 MB</p>
        </div>
        <label className="inline-flex cursor-pointer">
          <input
            className="sr-only"
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.txt,.doc,.docx,.xls,.xlsx"
            disabled={busy}
            onChange={(event) => void upload(event)}
          />
          <span className="inline-flex min-h-9 items-center rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Upload className="mr-2 size-4" />
            {busy ? "Uploading…" : "Upload"}
          </span>
        </label>
      </div>
      {errorText && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 p-2 text-xs text-rose-800">
          {errorText}
        </p>
      )}
      {attachments.isLoading ? (
        <p className="py-4 text-sm text-slate-500">Loading files…</p>
      ) : attachments.error ? (
        <p role="alert" className="py-3 text-sm text-rose-700">
          Could not load attachments: {attachments.error.message}
        </p>
      ) : attachments.data?.length ? (
        <ul className="mt-3 divide-y divide-slate-100">
          {attachments.data.map((file) => (
            <li key={file.id} className="flex items-center gap-3 py-3">
              <Paperclip className="size-4 shrink-0 text-violet-700" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{file.file_name}</span>
                <span className="text-xs text-slate-500">
                  {formatSize(file.file_size_bytes)} ·{" "}
                  {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(
                    new Date(file.created_at),
                  )}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={"Download " + file.file_name}
                onClick={() => void download(file)}
              >
                <Download className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-4 text-sm text-slate-500">No files attached.</p>
      )}
    </section>
  );
}
