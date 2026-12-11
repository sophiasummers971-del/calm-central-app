import { createClient } from "@supabase/supabase-js";
import { expect, test } from "bun:test";
import type { Database } from "../src/integrations/supabase/types";
import { readSupportScreenshot } from "../src/lib/support-screenshot.server";

test("checks the live admin role on every screenshot request after revocation", async () => {
  let isAdmin = true;
  let downloads = 0;
  let rowReads = 0;
  const client = createClient<Database>("https://example.test", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input) => {
        const url = String(input);
        if (url.includes("/rpc/has_role")) {
          return Response.json(isAdmin);
        }
        if (url.includes("/rest/v1/support_requests")) {
          rowReads += 1;
          return Response.json({ screenshot_path: "owner/picture.png" });
        }
        if (url.includes("/storage/v1/object/")) {
          downloads += 1;
          return new Response(new Uint8Array([1, 2, 3]), {
            headers: { "Content-Type": "image/png" },
          });
        }
        throw new Error("Unexpected request");
      },
    },
  });
  expect(await readSupportScreenshot(client, "test-user", "test-message")).toEqual({
    dataUrl: "data:image/png;base64,AQID",
  });
  isAdmin = false;
  await expect(readSupportScreenshot(client, "test-user", "test-message")).rejects.toThrow(
    "Not allowed",
  );
  expect(downloads).toBe(1);
  expect(rowReads).toBe(1);
});

test("fails closed if the current admin role cannot be verified", async () => {
  const client = createClient<Database>("https://example.test", "test-publishable-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async () => Response.json({ message: "Unavailable" }, { status: 403 }),
    },
  });
  await expect(readSupportScreenshot(client, "test-user", "test-message")).rejects.toThrow(
    "Not allowed",
  );
});
