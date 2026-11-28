import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type CrmCustomField = {
  id: string;
  organisation_id: string;
  entity_type: "lead" | "contact" | "account" | "opportunity";
  field_key: string;
  label: string;
  field_type: "text" | "number" | "date" | "boolean" | "select";
  is_required: boolean;
  options: string[];
  position: number;
  is_active: boolean;
};
export type CustomFieldValues = Record<string, unknown>;
const inputClass =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100";

export function useCrmCustomFields(
  organisationId: string | undefined,
  entity: "lead" | "contact" | "account" | "opportunity",
) {
  return useQuery({
    queryKey: ["crm-custom-fields", organisationId, entity],
    enabled: Boolean(organisationId && supabase),
    queryFn: async () => {
      if (!supabase || !organisationId) throw new Error("Supabase is not configured.");
      const { data, error } = await supabase
        .from("crm_custom_field_definitions")
        .select("*")
        .eq("organisation_id", organisationId)
        .eq("entity_type", entity)
        .eq("is_active", true)
        .order("position")
        .order("label");
      if (error) throw error;
      return (data ?? []) as CrmCustomField[];
    },
  });
}

export function normalizeCustomFieldValues(
  fields: CrmCustomField[],
  values: CustomFieldValues,
  existing: CustomFieldValues = {},
): CustomFieldValues {
  const result = { ...existing };
  for (const field of fields) {
    const value = values[field.field_key];
    if (value === undefined || value === null || value === "") {
      delete result[field.field_key];
      continue;
    }
    if (field.field_type === "number") {
      const number = typeof value === "number" ? value : Number(value);
      if (Number.isFinite(number)) result[field.field_key] = number;
      else result[field.field_key] = value;
    } else result[field.field_key] = value;
  }
  return result;
}

export function CustomFieldsEditor({
  fields,
  values,
  onChange,
}: {
  fields: CrmCustomField[];
  values: CustomFieldValues;
  onChange: (values: CustomFieldValues) => void;
}) {
  if (!fields.length) return null;
  function update(field: CrmCustomField, value: unknown) {
    onChange({ ...values, [field.field_key]: value });
  }
  return (
    <fieldset className="rounded-xl border border-slate-200 p-4 sm:col-span-2">
      <legend className="px-2 text-sm font-semibold text-slate-800">Custom fields</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => {
          const raw = values[field.field_key];
          return (
            <label key={field.id} className="grid gap-1.5 text-sm font-medium text-slate-700">
              {field.label}
              {field.is_required && <span className="sr-only"> required</span>}
              {field.field_type === "select" ? (
                <select
                  required={field.is_required}
                  className={inputClass}
                  value={String(raw ?? "")}
                  onChange={(event) => update(field, event.target.value || undefined)}
                >
                  <option value="">Choose {field.label.toLowerCase()}</option>
                  {field.options.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              ) : field.field_type === "boolean" ? (
                <select
                  required={field.is_required}
                  className={inputClass}
                  value={raw === undefined ? "" : String(Boolean(raw))}
                  onChange={(event) =>
                    update(
                      field,
                      event.target.value === "" ? undefined : event.target.value === "true",
                    )
                  }
                >
                  <option value="">Choose yes or no</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              ) : (
                <input
                  required={field.is_required}
                  type={field.field_type}
                  step={field.field_type === "number" ? "any" : undefined}
                  maxLength={field.field_type === "text" ? 2000 : undefined}
                  className={inputClass}
                  value={raw === undefined || raw === null ? "" : String(raw)}
                  onChange={(event) => update(field, event.target.value)}
                />
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
