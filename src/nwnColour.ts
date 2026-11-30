// NWN colour codes in text from the game.
//
// Text written in game, and the TLK's own strings, can carry the engine's
// colour tokens: "<c" and three bytes (red, green, blue) then ">", closed by
// "</c>". The API sends the text as Unicode, so a byte from 0x80 to 0x9F
// arrives as its Windows-1252 character and has to be turned back into the
// byte.
const CP1252_HIGH = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8DŽ\x8F\x90‘’“”•–—˜™š›œ\x9DžŸ";
const byteOf = (c: string) => {
  const i = CP1252_HIGH.indexOf(c);
  return i >= 0 ? 0x80 + i : c.charCodeAt(0) & 0xff;
};
const COLOUR_TOKEN = /<c([\s\S]{3})>|<\/c>/g;

// The text in runs, each with its colour as CSS or null for the default. A
// new colour replaces the last rather than nesting, as in game. `start` is
// where the run began in the text, which makes a stable key.
export function colourRuns(text: string): { start: number, text: string, colour: string | null }[] {
  const runs: { start: number, text: string, colour: string | null }[] = [];
  let colour: string | null = null;
  let last = 0;

  const push = (end: number) => {
    if (end > last) runs.push({ start: last, text: text.slice(last, end), colour });
  };

  for (const m of text.matchAll(COLOUR_TOKEN)) {
    push(m.index);
    colour = m[1] ? `rgb(${[...m[1]].map(byteOf).join(", ")})` : null;
    last = m.index + m[0].length;
  }
  push(text.length);

  return runs;
}

// The text without its colour tokens.
export const plainText = (text: string) => text.replace(COLOUR_TOKEN, "");

export const hasWords = (text: string) => plainText(text).trim() !== "";
