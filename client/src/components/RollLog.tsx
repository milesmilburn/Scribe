import { useEffect, useRef, useState } from "react";
import { useSessionStore } from "../stores/useSessionStore";

type RollHandler = (notation: string, label: string | null) => Promise<void>;
type ChatHandler = (content: string) => Promise<void>;

export default function RollLog({ onRoll, onChat }: { onRoll: RollHandler; onChat: ChatHandler }) {
  const messages = useSessionStore((s) => s.messages);
  const [notation, setNotation] = useState("");
  const [chat, setChat] = useState("");
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Keep the log pinned to the newest message.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function handleRoll() {
    setError(null);
    if (!notation.trim()) return;
    try {
      await onRoll(notation.trim(), null);
      setNotation("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not roll dice.");
    }
  }

  async function handleChat() {
    setError(null);
    if (!chat.trim()) return;
    try {
      await onChat(chat.trim());
      setChat("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not post message.");
    }
  }

  return (
    <div className="bg-neutral-900 border border-neutral-700 rounded-lg shadow-sm p-4 w-full">
      <h2 className="font-display text-xl text-neutral-100 mb-2">Roll Log</h2>

      <div
        ref={scrollRef}
        className="h-64 overflow-y-auto border border-neutral-700 rounded-md p-2 mb-3 bg-neutral-950 space-y-1"
      >
        {messages.length === 0 && (
          <p className="text-neutral-500 text-sm italic">No rolls or messages yet.</p>
        )}
        {messages.map((m) => (
          <div
            key={m.chatMessageId}
            className={
              m.isRollResult
                ? "text-sm text-neutral-100 bg-neutral-800 border-l-4 border-blue-500 rounded-sm px-2 py-1"
                : "text-sm text-neutral-200 px-2 py-1"
            }
          >
            <span className="font-semibold text-neutral-300">{m.senderName}:</span>{" "}
            <span>{m.content}</span>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex gap-2 min-w-0">
          <input
            value={notation}
            onChange={(e) => setNotation(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleRoll()}
            placeholder="e.g. 2d6+3"
            maxLength={64}
            className="flex-1 min-w-0 border border-neutral-600 bg-neutral-800 rounded-md px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleRoll}
            className="shrink-0 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-3 py-1 rounded-md cursor-pointer transition-colors"
          >
            Roll
          </button>
        </div>

        <div className="flex gap-2 min-w-0">
          <input
            value={chat}
            onChange={(e) => setChat(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleChat()}
            placeholder="Say something..."
            maxLength={500}
            className="flex-1 min-w-0 border border-neutral-600 bg-neutral-800 rounded-md px-3 py-2 text-sm text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={handleChat}
            className="shrink-0 bg-blue-700 hover:bg-blue-600 text-white text-sm font-medium px-3 py-1 rounded-md cursor-pointer transition-colors"
          >
            Send
          </button>
        </div>
      </div>

      {error && <p className="text-neutral-100 font-semibold text-sm mt-2">{error}</p>}
    </div>
  );
}
