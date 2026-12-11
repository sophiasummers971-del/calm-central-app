import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export async function readSupportScreenshot(
  client: SupabaseClient<Database>,
  userId: string,
  id: string,
): Promise<{ dataUrl: string | null }> {
  // Re-read the role for every request, before reading any attachment details.
  const { data: isAdmin, error: roleError } = await client.rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (roleError || isAdmin !== true) throw new Error("Not allowed");

  const { data: row, error } = await client
    .from("support_requests")
    .select("screenshot_path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Screenshot unavailable");
  if (!row?.screenshot_path) return { dataUrl: null };

  // Caller-scoped storage enforces the current role again during download.
  const file = await client.storage.from("support-screenshots").download(row.screenshot_path);
  if (file.error || !file.data) return { dataUrl: null };

  const bytes = new Uint8Array(await file.data.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return { dataUrl: `data:${file.data.type || "image/png"};base64,${btoa(binary)}` };
}
