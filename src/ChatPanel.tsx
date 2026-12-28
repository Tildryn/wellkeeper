import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./PlayerListItem.css";
import "./ChatPanel.css";
import ChatEntryRow from "./ChatEntryRow";
import WriteLine from "./WriteLine";
import { weave, type ChatEntry } from "./chatEntries";
import { IconChat, IconEar, IconX } from "./Icons";
import type { DMChannel } from "./useDMChannel";
import type { Eavesdrop } from "./useEavesdrop";
import type { HeardLine, WriteTo } from "./types";

// What this DM hears of the game's chat, docked along the bottom of every page:
// the DM channel, and woven in with it whatever is overheard from the characters
// they are eavesdropping on. They write tells and shouts from here too.
//
// What is overheard is drawn in the game's own colours, so it fades with distance
// and shows its emotes as it does for a DM eavesdropping in game.

// Lines overheard through the same characters in the same area share one
// heading, given again only when either changes. Lines of the DM channel in
// between do not count.
const heading = (line: HeardLine) => `Through ${line.through}${line.area ? ` in ${line.area}` : ""}`;

function withHeadings(entries: ChatEntry[]): { entry: ChatEntry, through: string | null }[] {
  let last: string | null = null;
  return entries.map((entry) => {
    if (entry.kind !== "heard") return { entry, through: null };
    const now = heading(entry.line);
    const through = now === last ? null : now;
    last = now;
    return { entry, through };
  });
}

const keyOf = (to: WriteTo) => (to.kind === "tell" ? to.pcid : "shout");

interface ChatPanelProps {
  eavesdrop: Eavesdrop;
  dmChannel: DMChannel;
  // Whom the DM is writing to, if anyone. The player list can start it too.
  writeTo: WriteTo | null;
  onWriteTo: (to: WriteTo | null) => void;
}

function ChatPanel({ eavesdrop, dmChannel, writeTo, onWriteTo }: ChatPanelProps) {
  const { listening, lines, received, ended, readError, changeError, stop, stopAll, clear } = eavesdrop;
  const overhearing = listening.length > 0;

  // Expanded or minimised by hand, or null for neither. Left alone, it is open
  // while there is anything overheard to read, and a bar while there is not.
  const [choice, setChoice] = useState<boolean | null>(null);
  const open = choice ?? (overhearing || lines.length > 0 || ended);

  // It opens to be written in, and for the first character listened to.
  const [last, setLast] = useState({ writeTo, overhearing });
  if (last.writeTo !== writeTo || last.overhearing !== overhearing) {
    setLast({ writeTo, overhearing });
    if (writeTo && writeTo !== last.writeTo) setChoice(true);
    else if (overhearing && !last.overhearing) setChoice(null);
  }

  // How many lines had arrived when it was last open.
  const [seen, setSeen] = useState({ heard: received, dms: dmChannel.received });
  if (open && (seen.heard !== received || seen.dms !== dmChannel.received)) {
    setSeen({ heard: received, dms: dmChannel.received });
  }
  const unheard = open ? 0 : received - seen.heard;
  const unreadDMs = open ? 0 : dmChannel.received - seen.dms;

  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const entries = useMemo(
    () => withHeadings(weave(lines, dmChannel.lines, dmChannel.told)), [lines, dmChannel.lines, dmChannel.told]);

  // The log follows the newest line, unless the DM has scrolled back up.
  const logRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const newest = entries[entries.length - 1]?.entry.key;

  useLayoutEffect(() => {
    const log = logRef.current;
    if (log && following.current) log.scrollTop = log.scrollHeight;
  }, [newest, entries.length, open, writeTo]);

  function handleScroll() {
    const log = logRef.current;
    if (log) following.current = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
  }

  async function send(to: WriteTo, text: string) {
    if (to.kind === "tell") await dmChannel.tell(to.pcid, to.name, text);
    else await dmChannel.shout(text);
    following.current = true;
  }

  if (!dmChannel.available && !overhearing && lines.length === 0 && !ended && !changeError) return null;

  return (
    <section className={`chat-panel${open ? " chat-panel--open" : ""}`} aria-labelledby="chat-panel-title">
      <div className="chat-panel__head">
        <h2 className="chat-panel__title" id="chat-panel-title"><IconChat /> Chat</h2>
        {overhearing ? (
          <ul className="chat-panel__listening" aria-label="Eavesdropping On">
            {listening.map((who) => (
              <li key={who.pcid} className={`chat-panel__who${who.online ? "" : " chat-panel__who--offline"}`}
                title={who.online ? `Eavesdropping on ${who.name}` : `${who.name} is not online. You will hear them again when they are.`}>
                <IconEar /> {who.name}{!who.online && " (Offline)"}
                <button type="button" className="chat-panel__stop" aria-label={`Stop eavesdropping on ${who.name}`}
                  title={`Stop eavesdropping on ${who.name}`} onClick={() => stop(who.pcid)}><IconX /></button>
              </li>
            ))}
          </ul>
        ) : <div className="chat-panel__listening" />}
        {unreadDMs > 0 && <span className="chat-panel__unread chat-panel__unread--dms" role="status">{unreadDMs} new on the DM channel</span>}
        {unheard > 0 && <span className="chat-panel__unread" role="status">{unheard} overheard</span>}
        <div className="chat-panel__controls">
          {dmChannel.available && (
            <button type="button" className="refresh-btn" title="Shout to everyone in the game" onClick={() => onWriteTo({ kind: "shout" })}>Shout</button>
          )}
          {listening.length > 1 && <button type="button" className="refresh-btn" onClick={stopAll}>Stop All</button>}
          {!overhearing && (lines.length > 0 || ended || changeError) && (
            <button type="button" className="refresh-btn" title="Clear what was overheard" onClick={clear}>Clear</button>
          )}
          <button type="button" className="refresh-btn" aria-expanded={open} aria-controls="chat-panel-log"
            onClick={() => { following.current = true; setChoice(!open); }}>
            {open ? "Minimise" : "Expand"}
          </button>
        </div>
      </div>

      {changeError && <p role="alert" className="chat-panel__error">{changeError}</p>}
      {readError && overhearing && <p role="alert" className="chat-panel__error">{readError} Trying again…</p>}
      {dmChannel.error && dmChannel.available && dmChannel.error !== readError && (
        <p role="alert" className="chat-panel__error">The DM channel cannot be read: {dmChannel.error} Trying again…</p>
      )}
      {ended && <p role="status" className="chat-panel__note">The game has restarted, which ended every eavesdrop. Start them again from Online Players.</p>}

      {/* Focusable, so that it can be scrolled from the keyboard. */}
      <div id="chat-panel-log" className="chat-panel__log" role="log" aria-label="Chat" tabIndex={0} hidden={!open}
        ref={logRef} onScroll={handleScroll}>
        {overhearing && lines.length === 0 && <p className="chat-panel__muted">Nothing overheard yet.</p>}
        {!overhearing && entries.length === 0 && <p className="chat-panel__muted">Nothing has been said on the DM channel in the last few hours.</p>}
        {entries.map(({ entry, through }) => (
          <Fragment key={entry.key}>
            {through && <p className="chat-panel__through">{through}</p>}
            <ChatEntryRow entry={entry} onReply={(pcid, name) => onWriteTo({ kind: "tell", pcid, name })} />
          </Fragment>
        ))}
      </div>

      {open && writeTo && (
        <WriteLine
          key={keyOf(writeTo)}
          to={writeTo}
          draft={drafts[keyOf(writeTo)] ?? ""}
          onDraft={(text) => setDrafts((prev) => ({ ...prev, [keyOf(writeTo)]: text }))}
          onSend={(text) => send(writeTo, text)}
          onClose={() => onWriteTo(null)}
        />
      )}
    </section>
  );
}

export default ChatPanel;
