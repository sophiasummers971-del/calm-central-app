import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useStore } from "zustand";
import ReactMarkdown from "react-markdown";
import { ArrowUp, RotateCcw, ShieldCheck, Square, Sparkles } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useSessionUser } from "@/lib/auth";
import { sortJournalEntries, type JournalEntry } from "@/lib/health-journal";
import { journalAssistantInputSchema } from "@/lib/journal-assistant";
import { askJournalAssistant } from "@/lib/journal-assistant-service";
import { createJournalAssistantStore } from "@/lib/journal-assistant-store";

export function JournalAssistant({ entries, ready }: { entries: JournalEntry[]; ready: boolean }) {
  const { user, ready: authReady } = useSessionUser();
  return (
    <section className="my-8 border-y border-border py-6" aria-labelledby="journal-assistant-title">
      <div className="mb-4 flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Sparkles aria-hidden="true" />
        </span>
        <div>
          <p className="text-xs font-semibold text-primary">A moment to reflect</p>
          <h2 id="journal-assistant-title" className="font-display text-xl font-bold">
            Ask your journal
          </h2>
        </div>
      </div>
      <p className="mb-4 text-sm text-muted-foreground">
        General information, not a diagnosis or medical advice. For an emergency call 999; for
        urgent non-emergency help use NHS 111.
      </p>
      {!authReady || !ready ? (
        <p role="status">Checking your account…</p>
      ) : !user ? (
        <div className="flex flex-wrap items-center gap-3">
          <p>Sign in to ask about your journal privately.</p>
          <Button asChild variant="outline">
            <Link to="/auth" search={{ next: "/health-journal" }}>
              Sign in
            </Link>
          </Button>
        </div>
      ) : (
        <SignedInJournalAssistant key={user.id} entries={entries} />
      )}
    </section>
  );
}

function SignedInJournalAssistant({ entries }: { entries: JournalEntry[] }) {
  const [store] = useState(createJournalAssistantStore);
  const { messages, answer, busy, error } = useStore(store);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [question, setQuestion] = useState("");
  const active = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const selected = sortJournalEntries(entries).filter((entry) => selectedIds.includes(entry.id));
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      store.getState().reset();
    };
  }, [store]);

  function resetConversation() {
    if (active.current) return;
    store.getState().reset();
    setQuestion("");
    setConsent(false);
  }
  async function ask() {
    if (active.current) return;
    const parsed = journalAssistantInputSchema.safeParse({
      question,
      entries: selected,
      history: messages,
      consent,
    });
    if (!parsed.success) {
      store.setState({
        error: parsed.error.issues[0]?.message ?? "Check your selected entries and consent.",
      });
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    store.setState({ busy: true, answer: "", error: "" });
    try {
      await askJournalAssistant(parsed.data, controller.signal, (text) => {
        if (mounted.current && !controller.signal.aborted)
          store.setState((state) => ({ answer: state.answer + text }));
      });
      const completeAnswer = store.getState().answer;
      if (!completeAnswer.trim())
        throw new Error("No answer was returned. Your question is still here.");
      if (mounted.current && !controller.signal.aborted) {
        store.setState({
          messages: [
            ...messages,
            { role: "user", content: parsed.data.question },
            { role: "assistant", content: completeAnswer },
          ],
          answer: "",
        });
        setQuestion("");
      }
    } catch (failure) {
      if (!mounted.current) return;
      store.setState({
        error: controller.signal.aborted
          ? "Stopped. Any partial answer below is incomplete."
          : failure instanceof Error
            ? failure.message
            : "The answer could not be completed.",
      });
    } finally {
      active.current = null;
      if (mounted.current) store.setState({ busy: false });
    }
  }

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div className="min-w-0 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-semibold">Entries to include</h3>
          <span className="text-xs text-muted-foreground">{selected.length}/20 selected</span>
        </div>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Save a journal entry below before asking a question.
          </p>
        ) : (
          <ul className="max-h-72 space-y-3 overflow-y-auto pr-2">
            {sortJournalEntries(entries).map((entry) => (
              <li key={entry.id}>
                <Label className="flex cursor-pointer items-start gap-3 rounded-md border border-border p-3">
                  <Checkbox
                    checked={selectedIds.includes(entry.id)}
                    disabled={
                      busy ||
                      messages.length > 0 ||
                      (selected.length >= 20 && !selectedIds.includes(entry.id))
                    }
                    onCheckedChange={(checked) => {
                      setConsent(false);
                      setSelectedIds((ids) =>
                        checked === true ? [...ids, entry.id] : ids.filter((id) => id !== entry.id),
                      );
                    }}
                    aria-label={`Include entry ${format(parseISO(entry.date), "dd/MM/yyyy")}`}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">
                      {format(parseISO(entry.date), "dd/MM/yyyy")} {entry.mood && `· ${entry.mood}`}
                    </span>
                    <span className="mt-1 block whitespace-pre-wrap break-words text-xs font-normal text-muted-foreground">
                      {[entry.food, entry.symptoms].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-start gap-2 text-sm text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <p>
            Your journal stays on this device. Only selected entries, your question and this
            conversation are sent for AI processing. Answers are not saved to your account and clear
            when you leave this page.
          </p>
        </div>
        <Label className="flex items-start gap-3 text-sm leading-relaxed">
          <Checkbox
            id="journal-ai-consent"
            checked={consent}
            disabled={busy || selected.length === 0}
            onCheckedChange={(checked) => setConsent(checked === true)}
          />
          <span>I agree to send these selected entries and questions for AI processing.</span>
        </Label>
      </div>
      <div className="min-w-0">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h3 className="font-semibold">Your conversation</h3>
          <Button
            variant="ghost"
            size="icon"
            title="New conversation"
            aria-label="New conversation"
            disabled={busy}
            onClick={resetConversation}
          >
            <RotateCcw />
          </Button>
        </div>
        <div
          className="max-h-[32rem] space-y-4 overflow-y-auto"
          role="log"
          aria-label="Journal conversation"
          aria-live="off"
        >
          {messages.length === 0 && !answer && (
            <p className="mb-5 text-sm text-muted-foreground">
              What would you like to reflect on today?
            </p>
          )}
          {messages.map((message, index) => (
            <article
              key={index}
              className={`break-words border-l-2 py-2 pl-4 ${message.role === "user" ? "border-accent" : "border-primary"}`}
            >
              <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                {message.role === "user" ? "You" : "Journal assistant"}
              </h4>
              <AnswerMarkdown text={message.content} />
            </article>
          ))}
          {answer && (
            <article className="break-words border-l-2 border-primary py-2 pl-4">
              <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
                Journal assistant{busy ? " · Writing…" : " · Partial answer"}
              </h4>
              <AnswerMarkdown text={answer} />
            </article>
          )}
        </div>
        <form
          className="mt-5 space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ask();
          }}
        >
          <Label htmlFor="journal-question">Your question</Label>
          <Textarea
            id="journal-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={2000}
            rows={3}
            disabled={busy}
            placeholder="What patterns do my notes show, and what could I ask my GP?"
          />
          {error && (
            <p role="alert" className="break-words text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-xs text-muted-foreground">
              {busy
                ? "Reflecting on your selected entries…"
                : messages.length >= 40
                  ? "Start a new conversation to continue."
                  : `${selected.length} selected ${selected.length === 1 ? "entry" : "entries"}`}
            </p>
            {busy ? (
              <Button type="button" variant="outline" onClick={() => active.current?.abort()}>
                <Square />
                Stop
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={
                  !consent || !question.trim() || selected.length === 0 || messages.length >= 40
                }
              >
                <ArrowUp />
                Ask journal
              </Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function AnswerMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm leading-relaxed [&_h2]:mt-4 [&_h2]:font-semibold [&_h3]:mt-3 [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_p]:my-2 [&_ul]:list-disc">
      <ReactMarkdown components={{ a: ({ children }) => <span>{children}</span>, img: () => null }}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
