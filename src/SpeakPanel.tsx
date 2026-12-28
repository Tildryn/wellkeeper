import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./SpeakPanel.css";
import ChatEntryRow from "./ChatEntryRow";
import { weave } from "./chatEntries";
import { useNPCVoice } from "./useNPCVoice";
import type { DMChannelLine, HowSaid } from "./types";

// The longest line the server takes.
const MAX_LENGTH = 1000;

const HOWS: { how: HowSaid, label: string }[] = [
  { how: "talk", label: "Talk" },
  { how: "whisper", label: "Whisper" },
  { how: "shout", label: "Shout" },
];

interface SpeakPanelProps {
  npc: { id: string, resref: string, name: string };
  authToken: string | null;
  // The area on the map beside this, which need not be the NPC's.
  shownAreaId: string | null;
  // The line being typed. It is the window's, so that it outlives a change of
  // NPC and Escape can leave it be.
  draft: string;
  onDraft: (text: string) => void;
  // The DM channel, for what is written to it meanwhile: the window covers the
  // panel it is otherwise shown in (ChatPanel).
  channel: DMChannelLine[];
  onShowArea: (areaId: string) => void;
  onClose: () => void;
}

// Speaking through an NPC picked on the Location window's map: what it hears,
// its own lines among it, and a line to have it say next.
function SpeakPanel({ npc, authToken, shownAreaId, draft, onDraft, channel, onShowArea, onClose }: SpeakPanelProps) {
  const { now, lines, error, say } = useNPCVoice(npc.id, npc.resref, authToken);
  const [how, setHow] = useState<HowSaid>("talk");
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const name = now?.name || npc.name;

  // The last line of the DM channel from before the NPC was picked. Those up to
  // it are no part of its conversation.
  const [before] = useState(() => channel[channel.length - 1]?.id ?? 0);
  const entries = useMemo(() => weave(lines, channel.filter((line) => line.id > before)), [lines, channel, before]);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  // The log follows the newest line, unless the DM has scrolled back up.
  const logRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const newest = entries[entries.length - 1]?.key;

  useLayoutEffect(() => {
    const log = logRef.current;
    if (log && following.current) log.scrollTop = log.scrollHeight;
  }, [newest]);

  function handleScroll() {
    const log = logRef.current;
    if (log) following.current = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  }

  async function send() {
    if (sending || now?.possessed || draft.trim() === "") return;
    setSending(true);
    setRefusal(null);
    try {
      await say(how, draft);
      following.current = true;
      onDraft("");
    } catch (err) {
      setRefusal((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  // Enter sends, as in the game's chat bar. Shift+Enter breaks the line, which
  // is only for writing it: it is said as one.
  function handleInputKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  }

  return (
    <section className="speak" aria-labelledby="speak-title">
      <div className="speak__head">
        <h3 className="speak__title" id="speak-title">Speaking as {name}</h3>
        <button type="button" className="refresh-btn" onClick={onClose}>Stop</button>
      </div>

      {now && now.area !== shownAreaId && (
        <p className="speak__note">
          {name} is in {now.area_name}. <button type="button" className="location-modal__link" onClick={() => onShowArea(now.area)}>Show on Map</button>
        </p>
      )}
      {now?.hidden && <p className="speak__note">Players cannot see or hear {name}.</p>}
      {now?.possessed && <p className="speak__note">A DM in game is possessing {name}, so only they can speak through it.</p>}
      {error && <p role="alert" className="speak__error">{error}</p>}

      {/* Focusable, so that it can be scrolled from the keyboard. */}
      <div className="speak__log" role="log" aria-label={`Heard by ${name}`} tabIndex={0} ref={logRef} onScroll={handleScroll}>
        {entries.length === 0 && <p className="speak__empty">What {name} says and hears will show here.</p>}
        {entries.map((entry) => <ChatEntryRow key={entry.key} entry={entry} />)}
      </div>

      {refusal && <p role="alert" className="speak__error">{refusal}</p>}

      <form className="speak__form" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <textarea
          ref={inputRef}
          className="ban-modal__input speak__input"
          aria-label={`Say as ${name}`}
          aria-describedby="speak-hint"
          placeholder="*nods* Good evening."
          rows={3}
          maxLength={MAX_LENGTH}
          value={draft}
          // Not disabled, which would take the focus off it between lines.
          readOnly={sending}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={handleInputKeyDown}
        />
        <div className="speak__row">
          <div className="speak__hows" role="group" aria-label="How to Say It">
            {HOWS.map((option) => (
              <button key={option.how} type="button" aria-pressed={how === option.how}
                className={`speak__how${how === option.how ? " speak__how--active" : ""}`}
                onClick={() => { setHow(option.how); inputRef.current?.focus(); }}>
                {option.label}
              </button>
            ))}
          </div>
          <button type="submit" className="speak__say" disabled={draft.trim() === "" || !!now?.possessed}>Say</button>
        </div>
        <p className="speak__hint" id="speak-hint">
          Written as in the game's chat: *actions*, /w, /s, and // for OOC, by your own chat settings. Enter says it.
        </p>
      </form>
    </section>
  );
}

export default SpeakPanel;
