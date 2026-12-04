import { createStore } from "zustand/vanilla";
import type { JournalMessage } from "./journal-assistant";

export function createJournalAssistantStore() {
  return createStore<{
    messages: JournalMessage[];
    answer: string;
    busy: boolean;
    error: string;
    reset: () => void;
  }>((set) => ({
    messages: [],
    answer: "",
    busy: false,
    error: "",
    reset: () => set({ messages: [], answer: "", busy: false, error: "" }),
  }));
}
