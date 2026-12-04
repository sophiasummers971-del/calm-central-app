import { z } from "zod";
import { journalEntrySchema } from "./health-journal";

export const journalMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(16000),
});
export type JournalMessage = z.infer<typeof journalMessageSchema>;

export const journalAssistantInputSchema = z
  .object({
    question: z.string().trim().min(1, "Write a question first.").max(2000),
    entries: z.array(journalEntrySchema).min(1, "Choose at least one journal entry.").max(20),
    history: z.array(journalMessageSchema).max(40),
    consent: z.literal(true),
  })
  .strict();
export type JournalAssistantInput = z.infer<typeof journalAssistantInputSchema>;

export const journalStreamEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);

export function parseJournalStreamLine(line: string) {
  return journalStreamEventSchema.parse(JSON.parse(line));
}

export function journalContext(input: JournalAssistantInput): string {
  return JSON.stringify(
    input.entries.map(({ date, mood, food, symptoms }) => ({ date, mood, food, symptoms })),
  );
}
