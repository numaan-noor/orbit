import { createClient } from "npm:@supabase/supabase-js@2.119.2";

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "access-control-allow-methods": "POST, OPTIONS",
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json" },
  });
}

function secretsMatch(provided: string, expected: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(provided);
  const b = encoder.encode(expected);
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse(405, { error: "Method not allowed." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("CRM_AUTOMATION_CRON_SECRET")?.trim();

  if (!supabaseUrl || !serviceRoleKey || !cronSecret) {
    return jsonResponse(503, { error: "Scheduled overdue automation runner is not configured." });
  }

  const providedSecret = request.headers.get("x-cron-secret")?.trim() ?? "";
  if (!providedSecret || !secretsMatch(providedSecret, cronSecret)) {
    return jsonResponse(401, { error: "Unauthorised scheduler request." });
  }

  let organisationId: string | undefined;
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (contentLength > 4096) {
    return jsonResponse(413, { error: "The request is too large." });
  }

  const rawBody = await request.text();
  if (rawBody.length > 4096) {
    return jsonResponse(413, { error: "The request is too large." });
  }
  if (rawBody.trim()) {
    let parsed: { organisation_id?: unknown };
    try {
      parsed = JSON.parse(rawBody) as { organisation_id?: unknown };
    } catch {
      return jsonResponse(400, { error: "A valid JSON request body is required." });
    }
    if (parsed.organisation_id !== undefined && parsed.organisation_id !== null) {
      if (
        typeof parsed.organisation_id !== "string" ||
        !uuidPattern.test(parsed.organisation_id.trim())
      ) {
        return jsonResponse(400, { error: "Valid organisation_id UUID is required." });
      }
      organisationId = parsed.organisation_id.trim();
    }
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  if (organisationId) {
    const { data, error } = await admin.rpc("crm_process_overdue_automations", {
      target_organisation_id: organisationId,
    });
    if (error) {
      console.error("Failed to process overdue automations for organisation", error.code);
      return jsonResponse(500, { error: "Overdue automation processing failed." });
    }
    return jsonResponse(200, {
      organisations_processed: 1,
      tasks_dispatched: typeof data === "number" ? data : 0,
    });
  }

  const { data, error } = await admin.rpc("crm_process_all_overdue_automations");
  if (error) {
    console.error("Failed to process batch overdue automations", error.code);
    return jsonResponse(500, { error: "Batch overdue automation processing failed." });
  }

  const summary =
    data && typeof data === "object"
      ? (data as { organisations_processed?: number; tasks_dispatched?: number })
      : {};
  return jsonResponse(200, {
    organisations_processed: summary.organisations_processed ?? 0,
    tasks_dispatched: summary.tasks_dispatched ?? 0,
  });
});
