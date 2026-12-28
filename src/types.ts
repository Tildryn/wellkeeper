// ── API response shapes ────────────────────────────────────────────────────

// The state of a character's Inner World button for the DM looking, as the
// in-game Player List shows it: nothing written (greyed), read and unchanged
// since, never opened by this DM, or changed since they last did. The last two
// make the button glow.
export type InnerWorldState = "empty" | "seen" | "unread" | "changed";

// The state of a character's Notes button for the DM looking, as the Inner
// World's: no notes on the character or its account, all read as they stand,
// some this DM has never opened, or some changed since they last did (added,
// edited, or deleted, here or in game). The last two make the button glow.
export type NotesState = "empty" | "seen" | "unread" | "changed";

// How many DM notes there are on a character, and on the account it is logged
// in on (or listed under, in the player search), and the button's state.
// Absent from an older API, and `state` from one older still.
export interface NoteCounts {
  character: number;
  account: number;
  state?: NotesState;
}

// When a character was created: the moment, for one made since the game began
// to record it, and otherwise only a date (YYYY-MM-DD) it was made before.
export type Created = { at: string } | { before: string };

export interface OnlinePlayer {
  // Optional only because the dummy data has neither.
  pcid?: string;
  public_cd_key: string;
  online_player_name: string;
  character_name: string;
  ip_address: string;
  logged_on_at: string;
  inner_world?: InnerWorldState;
  notes?: NoteCounts;
  // Absent when it is not known, or from an older API.
  created?: Created;
  // How many times it has Intruded. Absent from an older API.
  intrusions?: number;
}

// A DM logged in to the game. `character_name` is the DM avatar's name.
export interface OnlineDM {
  public_cd_key: string;
  online_player_name: string;
  character_name: string;
  logged_on_at: string;
}

export interface Character {
  pcid: string;
  character_name: string;
  inner_world: InnerWorldState;
  notes?: NoteCounts;
  // Absent when it is not known, or from an older API.
  created?: Created;
  // How many times it has Intruded. Absent from an older API.
  intrusions?: number;
}

// One DM note, written here or in game from the DM Player List. `updated` is
// null for a note never edited; `mine` says this DM wrote it, and so may
// change or delete it.
export interface DMNote {
  id: number;
  author: string;
  body: string;
  created: string;
  updated: string | null;
  mine?: boolean;
}

// `fingerprints` is each list as sent, null when empty, which the page sends
// back once the DM has been shown them, to stop the button glowing.
export interface DMNotes {
  character: DMNote[];
  account: DMNote[];
  fingerprints?: { character: string | null; account: string | null };
}

export interface Bond {
  type: number;
  type_name: string;
  description: string;
}

export interface InnerWorldPage {
  text: string;
  bonds: Bond[];
  state: InnerWorldState;
  fingerprint: number;
}

export interface CharacterDescription {
  description: string | null;
  source: "custom" | "character" | null;
  vault: boolean;
}

// An area in the running game. `id` tells one instance of an area from
// another; `resref` is the area file they share. `width` and `height` are in
// tiles of 10m, and `map` is the area's image under /maps, or null.
export interface GameArea {
  id: string;
  resref: string;
  name: string;
  tag: string;
  width: number;
  height: number;
  instance: number;
  players?: number;
  map: string | null;
}

// A point in an area, in metres from its south-west corner.
export interface MapPoint {
  x: number;
  y: number;
}

// Where an online character is. `area` is null while they are between areas.
// `driving` names the creature they are possessing, whose position this then
// is. `others` are the other characters in the same area.
export type CharacterLocation =
  | { online: false }
  | {
      online: true;
      name: string;
      dead: boolean;
      driving: string | null;
      area: GameArea | null;
      x?: number;
      y?: number;
      z?: number;
      facing?: number;
      others?: (MapPoint & { name: string, dm: boolean })[];
    };

// Someone in an area: a player's character, or a DM, whose `pcid` is then "".
// `driving` is as CharacterLocation's.
export interface PersonHere extends MapPoint {
  pcid: string;
  name: string;
  dm: boolean;
  driving: string | null;
}

// An NPC in an area. `id` is its object id, and `resref` its blueprint's, which
// goes back with it so that a stale id is caught. `possessed` is one a DM in
// game is in, which cannot be spoken through.
export interface NPCHere extends MapPoint {
  id: string;
  resref: string;
  name: string;
  possessed: boolean;
}

// GET /areas/:id/people.
export interface PeopleHere {
  pcs: PersonHere[];
  npcs: NPCHere[];
}

export type HowSaid = "talk" | "whisper" | "shout";

// A character this DM is eavesdropping on. One who has logged out stays on the
// list, and is heard again once they are back.
export interface Eavesdropped {
  pcid: string;
  name: string;
  online: boolean;
}

// A line overheard. `at` is in Unix seconds, `through` names the characters it
// was overheard through, comma-separated, and `text` has the game's colour
// codes in it (nwnColour.ts), which mark its emotes and how far it carried.
export interface OverheardLine {
  id: number;
  at: number;
  speaker: string;
  through: string;
  area: string;
  how: HowSaid;
  text: string;
}

// Line ids begin again when the game restarts, so the run is part of the key.
export type HeardLine = OverheardLine & { key: string };

// GET /npcs/:id/heard: what an NPC being spoken through has heard, and how it is
// now. `area` is the id of the area it is in, and `hidden` says that no player
// can see or hear it. `run` is as EavesdropState's.
export interface HeardByNPC {
  run: string;
  name: string;
  area: string;
  area_name: string;
  possessed: boolean;
  hidden: boolean;
  lines: OverheardLine[];
}

// GET /eavesdrop, and what starting and stopping answer with, without lines.
// `run` names the server's current run: line ids begin again with each.
export interface EavesdropState {
  run: string;
  listening: Eavesdropped[];
  lines: OverheardLine[];
}

// A line on the DM channel, from a player or a DM, or a DM's shout to everyone,
// which `to` says. `pcid` is null for a DM, `shown_as` is the name others saw when
// it was not the speaker's own, and `text` has the game's colour codes in it.
export interface DMChannelLine {
  id: number;
  at: number;
  to: "dms" | "everyone";
  pcid: string | null;
  speaker: string;
  shown_as: string;
  dm: boolean;
  area: string | null;
  text: string;
}

// GET /dm_channel. `upto` goes back as `after` to be sent only what is new.
export interface DMChannelLines {
  lines: DMChannelLine[];
  upto: number;
}

// A tell this DM sent from here. Only the page they sent it from has it: nothing
// on the server reads tells back.
export interface ToldLine {
  key: string;
  at: number;
  pcid: string;
  name: string;
  text: string;
}

// Whom a DM is writing to: one character's player, or everyone in the game.
export type WriteTo = { kind: "tell", pcid: string, name: string } | { kind: "shout" };

export interface BanBase {
  ban_id: number;
  ban_reason: string | null;
  ban_start: string;
  ban_end: string | null;
  ban_temporary: boolean;
  creator_display_name: string | null;
  ban_creator: string | null;
  ban_lifter: string | null;
  lifter_display_name: string | null;
}

export interface BanDetails {
  ban_id: number;
  cd_keys: string[];
  player_names: string[];
  ip_addresses: string[];
}

export type Ban = BanBase & BanDetails;

export interface PlayerData {
  public_cd_key: string;
  player_names: string[];
  ip_addresses: string[];
  characters: Character[];
}

export interface PlayerSession {
  public_cd_key: string;
  logged_on_at: string;
  logged_off_at: string | null;
}

export interface CdKey {
  public_cd_key: string;
  dm: boolean;
}

// ── Shared component types ─────────────────────────────────────────────────

export interface BanTarget {
  cdKeys: string[];
  playerNames: string[];
  ipAddresses: string[];
}

export interface BanPayload {
  ban_reason?: string;
  ban_temporary: boolean;
  ban_end?: string;
}

export interface BanEditFields {
  ban_reason?: string | null;
  ban_temporary?: boolean;
  ban_end?: string;
  add_cd_keys?: string[];
  remove_cd_keys?: string[];
  add_player_names?: string[];
  remove_player_names?: string[];
  add_ip_addresses?: string[];
  remove_ip_addresses?: string[];
}

export interface ExpandGen {
  v: number;
  expanded: boolean | null;
}

// A character's Description or Inner World, open in the viewer.
export interface CharacterView {
  kind: "description" | "inner_world";
  pcid: string;
  name: string;
}

// A character's DM notes, open in the notes viewer, with the account whose
// notes are shown beside them.
export interface NotesView {
  pcid: string;
  name: string;
  cdKey: string;
}

// An online character whose Location is open.
export interface LocationView {
  pcid: string;
  name: string;
}

// The character the Chat Log page is showing.
export interface ChatLogView {
  pcid: string;
  name: string;
}

// A character whose Character Sheet is open.
export interface SheetView {
  pcid: string;
  name: string;
}

// ── The Character Sheet (GET /characters/:pcid/sheet) ──────────────────────

// A number and how the in-game sheet's tooltip breaks it down, e.g.
// "Base 10 + Armour 5 + DEX 2". Attack Bonus and the saves separate parts
// with " | ".
export interface SheetValue {
  total: number;
  breakdown: string;
}

export interface SheetClass {
  id: number;
  name: string;
  level: number;
  // "" until one is chosen.
  archetype: string;
}

// `score` is the score now, gear and effects included, `base` the
// character's own. The same on a saved sheet, which has only the second.
export interface SheetAbility {
  ability: string;
  score: number;
  base: number;
  mod: number;
}

// The rest are live only. `over_cap` is how far the total would be past
// `max` but for the clamp that holds it there.
export interface SheetSkill {
  id: number;
  name: string;
  ability: string;
  ranks: number;
  max: number;
  ability_mod?: number;
  misc?: number;
  total?: number;
  over_cap?: number;
}

export interface SheetFeat {
  id: number;
  name: string;
  description: string;
}

// `shown` is false where the in-game sheet hides the cell.
export interface DamageCell {
  value: number;
  note: string;
  shown: boolean;
}

export interface SheetCombat {
  hp: SheetValue & { current: number };
  ac: SheetValue;
  saves: (SheetValue & { name: string })[];
  attack: { bonus: SheetValue; per_round: SheetValue; critical: string };
  damage: {
    weapon: string;
    min: number;
    max: number;
    strength: DamageCell;
    dexterity: DamageCell;
    enhancement: DamageCell;
    bonuses: { text: string; source: string; colour: [number, number, number] | null }[];
  };
  armour_check_penalty: number;
  immunities: { name: string; percent: number }[];
}

export interface SheetLevel {
  level: number;
  class: string;
  hit_die: number;
  ability: string | null;
  feats: { id: number; name: string }[];
  skills: { name: string; ranks: number }[];
}

// Live from the game for a character who is online, or read from the
// servervault for one who is not, which has no combat section and no skill
// totals. `saved_at` is when that save was made (for a live sheet, the level
// history's), and `game_error` why the game could not be asked, if it could
// not.
export interface CharacterSheet {
  source: "live" | "saved";
  saved_at: string | null;
  // Null when it is not known, and absent from an older API.
  created?: Created | null;
  // How many times they have Intruded. Absent from an older API.
  intrusions?: number;
  game_error: string | null;
  name: string;
  race: string;
  subrace: string;
  gender: number;
  deity: string;
  level: number;
  xp: number;
  next_level_xp: number | null;
  classes: SheetClass[];
  abilities: SheetAbility[];
  skills: SheetSkill[];
  feats: SheetFeat[];
  combat: SheetCombat | null;
  levels: SheetLevel[] | null;
}
