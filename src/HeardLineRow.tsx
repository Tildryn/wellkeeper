import "./ChatPanel.css";
import LineTime from "./LineTime";
import NwnText from "./NwnText";
import type { OverheardLine } from "./types";

const HOW = { talk: "", whisper: "Whisper", shout: "Shout" } as const;

// A line heard in game: when, who said it, how, and what, in the game's own
// colours.
function HeardLineRow({ line }: { line: OverheardLine }) {
  return (
    <p className="chat-panel__line">
      <LineTime at={line.at} />
      <span>
        <b className="chat-panel__speaker">{line.speaker}</b>
        {HOW[line.how] && <span className="chat-panel__how"> ({HOW[line.how]})</span>}
        {": "}<NwnText text={line.text} />
      </span>
    </p>
  );
}

export default HeardLineRow;
