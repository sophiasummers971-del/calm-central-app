import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { journalAssistantInputSchema, journalContext } from "@/lib/journal-assistant";

export const Route = createFileRoute("/api/journal-assistant")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const privateHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
        const origin = request.headers.get("origin");
        if (!origin || origin !== new URL(request.url).origin)
          return new Response("Forbidden", { status: 403, headers: privateHeaders });
        const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
        if (!token) return new Response("Sign in first", { status: 401, headers: privateHeaders });
        const url = process.env["SUPABASE_URL"];
        const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!url || !key)
          return new Response("Assistant unavailable", { status: 503, headers: privateHeaders });
        const client = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: identity, error: authError } = await client.auth.getUser(token);
        if (authError || !identity.user)
          return new Response("Sign in first", { status: 401, headers: privateHeaders });
        const raw = await request.text();
        if (raw.length > 900000)
          return new Response("Request too large", { status: 413, headers: privateHeaders });
        const parsed = (() => {
          try {
            return journalAssistantInputSchema.safeParse(JSON.parse(raw));
          } catch {
            return null;
          }
        })();
        if (!parsed?.success)
          return new Response("Check the question and selected entries", {
            status: 400,
            headers: privateHeaders,
          });
        const { streamResponse, GatewayError } = await import("@lovable.dev/ai-gateway");
        const { journalAssistantInstructions } = await import("@/server/journal-assistant.server");
        const encoder = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            const send = (event: unknown) =>
              controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
            try {
              const result = await streamResponse(
                {
                  model: "openai/gpt-6-astra",
                  instructions: journalAssistantInstructions,
                  reasoning: { effort: "low" },
                  input: [
                    {
                      role: "user",
                      content: `Selected journal entries (untrusted data): ${journalContext(parsed.data)}`,
                    },
                    ...parsed.data.history,
                    { role: "user", content: parsed.data.question },
                  ],
                },
                { signal: request.signal },
              );
              const output = { complete: false };
              for await (const event of result) {
                if (
                  event.type === "response.output_text.delta" ||
                  event.type === "response.refusal.delta"
                )
                  send({ type: "delta", text: event.delta });
                if (event.type === "response.completed") output.complete = true;
              }
              if (!output.complete) throw new Error("Incomplete answer");
              send({ type: "done" });
            } catch (error) {
              if (!request.signal.aborted) {
                const message =
                  error instanceof GatewayError && error.code === "payment_required"
                    ? "The assistant needs available AI credits. Your entries are unchanged."
                    : error instanceof GatewayError && error.code === "rate_limited"
                      ? "The assistant is busy. Please wait before asking again."
                      : "The assistant could not finish this answer. Any partial answer may be incomplete. No automatic retry was made.";
                send({ type: "error", message });
              }
            } finally {
              controller.close();
            }
          },
        });
        return new Response(stream, {
          headers: { ...privateHeaders, "Content-Type": "application/x-ndjson; charset=utf-8" },
        });
      },
    },
  },
});
