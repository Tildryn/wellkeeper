import { useEffect, useRef, useState } from "react";
import "./SpeakPanel.css";
import "./ChatPanel.css";
import type { WriteTo } from "./types";

// The longest line the server takes.
const MAX_LENGTH = 1000;

interface WriteLineProps {
  to: WriteTo;
  // The panel's, so that it is still there for whoever it was written to after
  // writing to someone else.
  draft: string;
  onDraft: (text: string) => void;
  // Rejects with the game's reason for refusing.
  onSend: (text: string) => Promise<void>;
  onClose: () => void;
}

// A tell to one player, or a shout to everyone in the game.
function WriteLine({ to, draft, onDraft, onSend, onClose }: WriteLineProps) {
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const shout = to.kind === "shout";
  const what = shout ? "Shout to everyone in the game" : `Tell to ${to.name}`;

  async function send() {
    if (sending || draft.trim() === "") return;
    setSending(true);
    setRefusal(null);
    try {
      await onSend(draft);
      onDraft("");
      // A tell is often one of several. A shout is not, and left open it would
      // take the next thing typed to everyone. The ref is empty once the DM has
      // gone on to write to someone else, whose tell this must not close.
      if (shout && inputRef.current) onClose();
    } catch (err) {
      setRefusal((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  // Enter sends, as in the game's chat bar. Shift+Enter breaks the line, which
  // is only for writing it: it is sent as one.
  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  }

  return (
    <form className="speak__form chat-panel__write" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div className="speak__row">
        <p className="chat-panel__to">{shout ? <b>{what}</b> : <>Tell to <b>{to.name}</b></>}</p>
        <button type="button" className="refresh-btn" onClick={onClose}>Cancel</button>
      </div>
      {refusal && <p role="alert" className="speak__error">{refusal}</p>}
      <textarea
        ref={inputRef}
        className="ban-modal__input speak__input"
        aria-label={what}
        aria-describedby="write-hint"
        rows={2}
        maxLength={MAX_LENGTH}
        value={draft}
        // Not disabled, which would take the focus off it between lines.
        readOnly={sending}
        onChange={(e) => onDraft(e.target.value)}
        onKeyDown={handleKeyDown}
      />
      <div className="speak__row">
        <p className="speak__hint" id="write-hint">
          {shout
            ? "Every player and DM in the game sees it, under your display name. Enter shouts it."
            : "They cannot answer with a tell, as you are not in the game, so they are asked to use the DM channel, which shows here. Enter sends it."}
        </p>
        <button type="submit" className="speak__say" disabled={draft.trim() === ""}>{shout ? "Shout" : "Send"}</button>
      </div>
    </form>
  );
}

export default WriteLine;
