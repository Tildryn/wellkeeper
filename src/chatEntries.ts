import type { DMChannelLine, HeardLine, ToldLine } from "./types";

// Everything a DM hears of the game's chat, in one list: what is overheard, the
// DM channel, and the tells they have sent.
export type ChatEntry =
  | { kind: "heard", key: string, line: HeardLine }
  | { kind: "channel", key: string, line: DMChannelLine }
  | { kind: "told", key: string, line: ToldLine };

// They come from different places, so all there is to order them by is the second
// each was said in. Each place's own lines are in order already, and stay so.
export function weave(heard: HeardLine[], channel: DMChannelLine[], told: ToldLine[] = []): ChatEntry[] {
  return [
    ...heard.map((line): ChatEntry => ({ kind: "heard", key: line.key, line })),
    ...channel.map((line): ChatEntry => ({ kind: "channel", key: `dm:${line.id}`, line })),
    ...told.map((line): ChatEntry => ({ kind: "told", key: line.key, line })),
  ].sort((a, b) => a.line.at - b.line.at);
}
