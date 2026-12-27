import "./EavesdropPanel.css";
import NwnText from "./NwnText";
import type { OverheardLine } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (seconds: number) => {
  const d = new Date(seconds * 1000);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const HOW = { talk: "", whisper: "Whisper", shout: "Shout" } as const;

// A line heard in game: when, who said it, how, and what, in the game's own
// colours.
function HeardLineRow({ line }: { line: OverheardLine }) {
  return (
    <p className="eavesdrop__line">
      <time className="eavesdrop__time" dateTime={new Date(line.at * 1000).toISOString()}
        title={new Date(line.at * 1000).toLocaleString()}>{clock(line.at)}</time>
      <span>
        <b className="eavesdrop__speaker">{line.speaker}</b>
        {HOW[line.how] && <span className="eavesdrop__how"> ({HOW[line.how]})</span>}
        {": "}<NwnText text={line.text} />
      </span>
    </p>
  );
}

export default HeardLineRow;
