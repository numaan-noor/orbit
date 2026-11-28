import { createClient } from "npm:@supabase/supabase-js@2.119.2";

type EmailMessage = {
  from: string;
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
};
type EmailProvider = {
  name: string;
  send(message: EmailMessage): Promise<string>;
};
type PreparedResponse = {
  id: string;
  status: "queued" | "sent" | "failed" | "not_sent" | "unknown";
  recipient_email: string;
  subject: string;
  body: string;
  provider_name: string | null;
  provider_message_id: string | null;
  delivery_error: string | null;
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

function configuredProvider(): EmailProvider | null {
  const provider = Deno.env.get("CRM_EMAIL_PROVIDER")?.trim().toLowerCase();
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (provider !== "resend" || !apiKey) return null;

  return {
    name: "resend",
    async send(message) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          "idempotency-key": message.idempotencyKey,
        },
        body: JSON.stringify({
          from: message.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
        }),
      });
      const result = (await response.json().catch(() => ({}))) as { id?: string };
      if (!response.ok)
        throw new Error(`Email provider rejected the request (HTTP ${response.status}).`);
      if (!result.id)
        throw new Error("Email provider accepted the request without returning a message ID.");
      return result.id;
    },
  };
}

async function finalize(
  admin: ReturnType<typeof createClient>,
  id: string,
  status: "sent" | "failed" | "not_sent" | "unknown",
  provider: string | null,
  providerMessageId: string | null,
  error: string | null,
) {
  const { data, error: rpcError } = await admin.rpc("crm_finalize_ticket_response", {
    target_response_id: id,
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

  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!token || !supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse(503, { error: "Authenticated Supabase email delivery is not configured." });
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
    return jsonResponse(401, { error: "Sign in before replying to a support case." });

  let input: { organisationId?: string; ticketId?: string; body?: string; idempotencyKey?: string };
  try {
    if (Number(request.headers.get("content-length") ?? 0) > 16_000) {
      return jsonResponse(413, { error: "The reply is too long." });
    }
    input = await request.json();
  } catch {
    return jsonResponse(400, { error: "A valid JSON request is required." });
  }
  if (
    !input.organisationId ||
    !input.ticketId ||
    typeof input.body !== "string" ||
    input.body.trim().length < 1 ||
    input.body.trim().length > 10_000 ||
    !input.idempotencyKey ||
    !/^[0-9a-f-]{36}$/i.test(input.idempotencyKey)
  ) {
    return jsonResponse(400, {
      error: "Organisation, ticket, reply text and a valid idempotency key are required.",
    });
  }

  const { data: preparedData, error: prepareError } = await userClient.rpc(
    "crm_prepare_ticket_response",
    {
      target_organisation_id: input.organisationId,
      target_ticket_id: input.ticketId,
      response_body: input.body.trim(),
      request_idempotency_key: input.idempotencyKey,
    },
  );
  if (prepareError) {
    const code = prepareError.code === "42501" ? 403 : prepareError.code === "23514" ? 422 : 400;
    return jsonResponse(code, { error: prepareError.message });
  }
  const prepared = preparedData as PreparedResponse;
  if (prepared.status !== "queued") {
    return jsonResponse(200, {
      id: prepared.id,
      status: prepared.status,
      provider: prepared.provider_name,
      error: prepared.delivery_error,
    });
  }

  const provider = configuredProvider();
  const sender = Deno.env.get("CRM_EMAIL_FROM")?.trim();
  if (!provider || !sender) {
    const message =
      "Not sent: set CRM_EMAIL_PROVIDER=resend, RESEND_API_KEY and CRM_EMAIL_FROM in Supabase Edge Function secrets.";
    try {
      await finalize(admin, prepared.id, "not_sent", null, null, message);
    } catch {
      return jsonResponse(503, {
        id: prepared.id,
        status: "unknown",
        error: "Email is not configured and the response status could not be saved.",
      });
    }
    return jsonResponse(200, { id: prepared.id, status: "not_sent", error: message });
  }

  try {
    const providerMessageId = await provider.send({
      from: sender,
      to: prepared.recipient_email,
      subject: prepared.subject,
      text: prepared.body,
      idempotencyKey: prepared.id,
    });
    const saved = await finalize(
      admin,
      prepared.id,
      "sent",
      provider.name,
      providerMessageId,
      null,
    );
    return jsonResponse(200, { id: prepared.id, status: saved.status, provider: provider.name });
  } catch (error) {
    const unknown = !(
      error instanceof Error && error.message.startsWith("Email provider rejected")
    );
    const status = unknown ? "unknown" : "failed";
    const detail = unknown
      ? "The provider did not confirm delivery. Check provider logs before retrying."
      : error.message;
    try {
      await finalize(admin, prepared.id, status, provider.name, null, detail);
    } catch {
      return jsonResponse(503, { id: prepared.id, status: "unknown", error: detail });
    }
    return jsonResponse(200, { id: prepared.id, status, provider: provider.name, error: detail });
  }
});
