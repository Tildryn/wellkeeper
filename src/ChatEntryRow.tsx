import "./ChatPanel.css";
import HeardLineRow from "./HeardLineRow";
import LineTime from "./LineTime";
import NwnText from "./NwnText";
import type { ChatEntry } from "./chatEntries";

interface ChatEntryRowProps {
  entry: ChatEntry;
  // Write to the player who wrote to the DMs. Absent where there is nowhere to
  // write it.
  onReply?: (pcid: string, name: string) => void;
}

// One line of the game's chat. What was not overheard says what it was, and
// stands out from what was.
function ChatEntryRow({ entry, onReply }: ChatEntryRowProps) {
  if (entry.kind === "heard") return <HeardLineRow line={entry.line} />;

  if (entry.kind === "told") {
    return (
      <p className="chat-panel__line chat-panel__line--apart chat-panel__line--told">
        <LineTime at={entry.line.at} />
        <span><span className="chat-panel__tag">Your Tell to {entry.line.name}</span>{entry.line.text}</span>
      </p>
    );
  }

  const { line } = entry;
  const { pcid, speaker } = line;

  return (
    <p className="chat-panel__line chat-panel__line--apart">
      <LineTime at={line.at} />
      <span>
        <span className="chat-panel__tag">{line.to === "dms" ? "DM Channel" : "Shout to Everyone"}</span>
        <b className="chat-panel__speaker">{speaker}</b>
        {line.shown_as && <span className="chat-panel__how"> (as {line.shown_as})</span>}
        {/* The game puts it on the name of a DM who shouts from here. */}
        {line.dm && !speaker.includes("DM") && <span className="chat-panel__how"> (DM)</span>}
        {!line.dm && line.area && <span className="chat-panel__how"> in {line.area}</span>}
        {": "}<NwnText text={line.text} />
        {onReply && pcid && !line.dm && (
          <button type="button" className="chat-panel__reply" aria-label={`Reply to ${speaker} with a tell`}
            title={`Send ${speaker} a tell`} onClick={() => onReply(pcid, speaker)}>Reply</button>
        )}
      </span>
    </p>
  );
}

export default ChatEntryRow;
