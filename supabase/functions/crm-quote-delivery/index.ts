import { createClient } from "npm:@supabase/supabase-js@2.119.2";

type QuotePayload = {
  quote_number: string;
  title: string;
  currency: string;
  valid_until: string | null;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  terms: string;
};
type QuoteItem = {
  name: string;
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_rate: number;
  line_total: number;
};
type PreparedDelivery = {
  delivery_id: string;
  status: "queued" | "sent" | "failed" | "not_sent" | "unknown";
  should_send: boolean;
  recipient_email?: string;
  recipient_name?: string;
  organisation_name?: string;
  quote?: QuotePayload;
  items?: QuoteItem[];
};

const corsHeaders = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
  "access-control-allow-methods": "POST, OPTIONS",
  "cache-control": "no-store",
};

function jsonResponse(status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "content-type": "application/json" },
  });
}

async function finalize(
  admin: ReturnType<typeof createClient>,
  id: string,
  status: "sent" | "failed" | "not_sent" | "unknown",
  provider: string | null,
  providerMessageId: string | null,
  error: string | null,
) {
  const { data, error: rpcError } = await admin.rpc("crm_finalize_quote_delivery", {
    target_delivery_id: id,
    delivery_status: status,
    sending_provider: provider,
    external_message_id: providerMessageId,
    failure_message: error,
  });
  if (rpcError) throw rpcError;
  return data as { id: string; status: string };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse(405, { error: "Method not allowed." });

  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!token || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(503, { error: "Authenticated quotation delivery is not configured." });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (authError || !authData.user)
    return jsonResponse(401, { error: "Sign in before sending a quotation." });

  let input: { organisationId?: string; quoteId?: string; idempotencyKey?: string };
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 16_000) {
      return jsonResponse(413, { error: "The request is too large." });
    }
    input = await request.json();
  } catch {
    return jsonResponse(400, { error: "A valid JSON request is required." });
  }
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (
    !input.organisationId ||
    !uuidPattern.test(input.organisationId) ||
    !input.quoteId ||
    !uuidPattern.test(input.quoteId) ||
    !input.idempotencyKey ||
    !uuidPattern.test(input.idempotencyKey)
  ) {
    return jsonResponse(400, {
      error: "Organisation, quotation and valid idempotency identifiers are required.",
    });
  }

  const { data, error: prepareError } = await userClient.rpc("crm_prepare_quote_delivery", {
    target_organisation_id: input.organisationId,
    target_quote_id: input.quoteId,
    request_idempotency_key: input.idempotencyKey,
  });
  if (prepareError) {
    const code = prepareError.code === "42501" ? 403 : prepareError.code === "23514" ? 422 : 400;
    return jsonResponse(code, { error: prepareError.message });
  }
  const prepared = data as PreparedDelivery;
  if (!prepared.should_send) {
    return jsonResponse(200, { id: prepared.delivery_id, status: prepared.status });
  }
  if (!prepared.quote || !prepared.items || !prepared.recipient_email) {
    try {
      await finalize(
        admin,
        prepared.delivery_id,
        "unknown",
        null,
        null,
        "The quotation delivery payload is incomplete.",
      );
    } catch {
      return jsonResponse(503, {
        id: prepared.delivery_id,
        status: "unknown",
        error: "The quotation delivery payload is incomplete and its status could not be saved.",
      });
    }
    return jsonResponse(500, {
      id: prepared.delivery_id,
      status: "unknown",
      error: "The quotation delivery payload is incomplete.",
    });
  }

  const providerName = Deno.env.get("CRM_EMAIL_PROVIDER")?.trim().toLowerCase();
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const sender = Deno.env.get("CRM_EMAIL_FROM")?.trim();
  if (providerName !== "resend" || !apiKey || !sender) {
    const message =
      "Not sent: configure CRM_EMAIL_PROVIDER=resend, RESEND_API_KEY and CRM_EMAIL_FROM in Supabase Edge Function secrets.";
    try {
      await finalize(admin, prepared.delivery_id, "not_sent", null, null, message);
    } catch {
      return jsonResponse(503, {
        id: prepared.delivery_id,
        status: "unknown",
        error: "Email is not configured and delivery status could not be saved.",
      });
    }
    return jsonResponse(200, { id: prepared.delivery_id, status: "not_sent", error: message });
  }

  const quote = prepared.quote;
  const lineText = prepared.items
    .map((item) => {
      const description = item.description ? `\n  ${item.description}` : "";
      return `- ${item.name}: ${item.quantity} × ${quote.currency} ${Number(item.unit_price).toFixed(2)}${item.discount_percent ? ` (${item.discount_percent}% discount)` : ""} = ${quote.currency} ${Number(item.line_total).toFixed(2)}${description}`;
    })
    .join("\n");
  const subject = `Quotation ${quote.quote_number}: ${quote.title}`.slice(0, 200);
  const body = [
    `Hello ${prepared.recipient_name || "there"},`,
    "",
    `${prepared.organisation_name || "Your ORBIT CRM organisation"} has sent you this quotation:`,
    `${quote.quote_number} · ${quote.title}`,
    quote.valid_until ? `Valid until: ${quote.valid_until}` : null,
    "",
    "Items:",
    lineText,
    "",
    `Subtotal: ${quote.currency} ${Number(quote.subtotal).toFixed(2)}`,
    `Discount: ${quote.currency} ${Number(quote.discount_amount).toFixed(2)}`,
    `Tax: ${quote.currency} ${Number(quote.tax_amount).toFixed(2)}`,
    `Total: ${quote.currency} ${Number(quote.total_amount).toFixed(2)}`,
    quote.terms ? `\nTerms:\n${quote.terms}` : null,
    "",
    "This email contains a quotation summary. Contact the sender if you need a signed or printable copy.",
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  let providerMessageId: string;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        "idempotency-key": prepared.delivery_id,
      },
      body: JSON.stringify({ from: sender, to: [prepared.recipient_email], subject, text: body }),
    });
    const result = (await response.json().catch(() => ({}))) as { id?: string };
    if (!response.ok)
      throw new Error(`Email provider rejected the request (HTTP ${response.status}).`);
    if (!result.id)
      throw new Error("Email provider accepted the request without returning a message ID.");
    providerMessageId = result.id;
  } catch (error) {
    const unknown = !(
      error instanceof Error && error.message.startsWith("Email provider rejected")
    );
    const status = unknown ? "unknown" : "failed";
    const message = unknown
      ? "The provider did not confirm delivery. Check provider logs before retrying."
      : (error as Error).message;
    try {
      await finalize(admin, prepared.delivery_id, status, "resend", null, message);
    } catch {
      return jsonResponse(503, { id: prepared.delivery_id, status: "unknown", error: message });
    }
    return jsonResponse(200, { id: prepared.delivery_id, status, error: message });
  }

  try {
    const saved = await finalize(
      admin,
      prepared.delivery_id,
      "sent",
      "resend",
      providerMessageId,
      null,
    );
    return jsonResponse(200, { id: prepared.delivery_id, status: saved.status });
  } catch {
    return jsonResponse(503, {
      id: prepared.delivery_id,
      status: "unknown",
      error: "The provider accepted the email but delivery status could not be saved.",
    });
  }
});
