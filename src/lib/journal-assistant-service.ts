import { supabase } from "@/integrations/supabase/client";
import {
  journalAssistantInputSchema,
  parseJournalStreamLine,
  type JournalAssistantInput,
} from "./journal-assistant";

export async function askJournalAssistant(
  input: JournalAssistantInput,
  signal: AbortSignal,
  onDelta: (text: string) => void,
) {
  const data = journalAssistantInputSchema.parse(input);
  const { data: sessionData, error } = await supabase.auth.getSession();
  if (error || !sessionData.session) throw new Error("Sign in before asking your journal.");
  const response = await fetch("/api/journal-assistant", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionData.session.access_token}`,
    },
    body: JSON.stringify(data),
    signal,
  });
  if (!response.ok || !response.body) {
    if (response.status === 401) throw new Error("Your sign-in has expired. Sign in again.");
    throw new Error("The journal assistant is unavailable. Your entries have not been changed.");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const buffer = { text: "", done: false };
  const consume = (line: string) => {
    if (!line.trim()) return;
    const event = parseJournalStreamLine(line);
    if (event.type === "error") throw new Error(event.message);
    if (event.type === "delta") onDelta(event.text);
    if (event.type === "done") buffer.done = true;
  };
  try {
    while (true) {
      const chunk = await reader.read();
      buffer.text += decoder.decode(chunk.value, { stream: !chunk.done });
      const lines = buffer.text.split("\n");
      buffer.text = lines.pop() ?? "";
      lines.forEach(consume);
      if (chunk.done) break;
    }
    if (buffer.text.trim()) consume(buffer.text);
    if (!buffer.done)
      throw new Error(
        "The answer was interrupted. Any partial answer is kept below; it may be incomplete.",
      );
  } finally {
    reader.releaseLock();
  }
}
