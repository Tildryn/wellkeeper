import { createdTitle } from "./characterAge";
import type { Created } from "./types";

// "1 Intrusion", "12 Intrusions".
const intrusionLine = (n: number) => `${n.toLocaleString()} Intrusion${n === 1 ? "" : "s"}`;

interface CharacterFactsProps {
  className: string;
  created?: Created | null;
  // How the creation date is written: ageLine, or createdLine in full.
  createdText: (created: Created) => string;
  intrusions?: number;
}

// The small line under a character's name: when they were created and how many
// times they have Intruded, each left out when it is not known, and the line
// with them.
function CharacterFacts({ className, created, createdText, intrusions }: CharacterFactsProps) {
  if (!created && intrusions === undefined) return null;
  return (
    <span className={className}>
      {created && <span title={createdTitle(created)}>{createdText(created)}</span>}
      {created && intrusions !== undefined && " · "}
      {intrusions !== undefined && (
        <span title="How many times this character has Intruded on a Scar, since the game began to count">
          {intrusionLine(intrusions)}
        </span>
      )}
    </span>
  );
}

export default CharacterFacts;
