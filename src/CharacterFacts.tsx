// "1 Intrusion", "12 Intrusions".
const intrusionLine = (n: number) => `${n.toLocaleString()} Intrusion${n === 1 ? "" : "s"}`;

interface CharacterFactsProps {
  className: string;
  intrusions?: number;
}

// The small line under a character's name: how many times they have Intruded,
// left out when it is not known.
function CharacterFacts({ className, intrusions }: CharacterFactsProps) {
  if (intrusions === undefined) return null;
  return (
    <span className={className}>
      <span title="How many times this character has Intruded on a Scar, since the game began to count">
        {intrusionLine(intrusions)}
      </span>
    </span>
  );
}

export default CharacterFacts;
