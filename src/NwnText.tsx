import { colourRuns } from "./nwnColour";

// Text from the game with each coloured run in its colour, the way the game
// draws it (nwnColour.ts).
function NwnText({ text }: { text: string }) {
  return (
    <>
      {colourRuns(text).map(run => run.colour
        ? <span key={run.start} style={{ color: run.colour }}>{run.text}</span>
        : run.text)}
    </>
  );
}

export default NwnText;
