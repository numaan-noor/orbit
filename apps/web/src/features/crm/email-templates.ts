export const CRM_EMAIL_TEMPLATE_VARIABLES = [
  "first_name",
  "last_name",
  "email",
  "company",
  "job_title",
  "account_name",
] as const;

export type CrmEmailTemplateValues = Partial<
  Record<(typeof CRM_EMAIL_TEMPLATE_VARIABLES)[number], string | null>
>;

export function unsupportedCrmEmailTemplateVariables(content: string): string[] {
  const found = [...content.matchAll(/{{\s*([^{}]+?)\s*}}/g)].map((match) =>
    match[1].trim().toLowerCase(),
  );
  return [
    ...new Set(
      found.filter(
        (name) =>
          !CRM_EMAIL_TEMPLATE_VARIABLES.includes(
            name as (typeof CRM_EMAIL_TEMPLATE_VARIABLES)[number],
          ),
      ),
    ),
  ];
}

export function renderCrmEmailTemplate(content: string, values: CrmEmailTemplateValues): string {
  return content.replace(/{{\s*([^{}]+?)\s*}}/g, (_match, rawName: string) => {
    const name = rawName.toLowerCase() as (typeof CRM_EMAIL_TEMPLATE_VARIABLES)[number];
    return unsupportedCrmEmailTemplateVariables(`{{${name}}}`).length
      ? `{{${name}}}`
      : (values[name] ?? "");
  });
}
