export type Typ = "Open" | "Close";

// A game's description holds its two times, e.g. "13:30-14:30" (IST).
export const gameTimes = (description?: string) => {
  const m = String(description || "").match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  return m ? { open: `${m[1]}:${m[2]}`, close: `${m[3]}:${m[4]}` } : null;
};

// A day runs 1am to 1am IST, so this is the date the box belongs to just after midnight too.
export const businessDate = (now = new Date()) => new Date(now.getTime() + 270 * 60000).toISOString().slice(0, 10);

// minutes since 1am IST, where the day starts
const fromOne = (h: number, m: number) => (h * 60 + m + 1380) % 1440;
const GRACE = 10; // a few minutes past close still belong to that game

export interface Slot {
  gameid: number;
  typ: Typ;
}

// When each game's results for the day were entered.
export interface ResultTimes {
  gameid: number;
  open_at: string | null;
  close_at: string | null;
}

// Which of a group's games a message belongs to, and whether it is Open or Close. Games do not
// overlap: each takes what comes after the one before it, up to shortly after its own close.
// The results decide the half: Open until the Open result is entered, Close after that. A message
// sent after the Close result goes to the group's next game; with none left it stays in Close.
export const slotOf = (games: { gameid: number; description?: string }[], sentAt: string, results: ResultTimes[] = []): Slot | null => {
  const timed = games
    .flatMap((g) => {
      const times = gameTimes(g.description);
      if (!times) return [];
      const at = (t: string) => fromOne(Number(t.split(":")[0]), Number(t.split(":")[1]));
      return [{ gameid: g.gameid, open: at(times.open), close: at(times.close) }];
    })
    .sort((a, b) => a.close - b.close);
  if (timed.length === 0) return null;
  const sent = new Date(sentAt).getTime();
  const ist = new Date(sent + 330 * 60000);
  const minute = fromOne(ist.getUTCHours(), ist.getUTCMinutes());
  let index = timed.findIndex((g, i) => minute < Math.min(g.close + GRACE, timed[i + 1]?.open ?? 1440));
  if (index < 0) index = timed.length - 1;
  const resultOf = (i: number) => results.find((r) => r.gameid === timed[i].gameid);
  while (index < timed.length - 1) {
    const closeAt = resultOf(index)?.close_at;
    if (!closeAt || sent < Date.parse(closeAt)) break;
    index += 1;
  }
  const game = timed[index];
  const result = resultOf(index);
  if (result?.open_at) return { gameid: game.gameid, typ: sent < Date.parse(result.open_at) ? "Open" : "Close" };
  // results from before entry times were kept have no Open time: the game's own time stands in
  if (result?.close_at) return { gameid: game.gameid, typ: minute < game.open ? "Open" : "Close" };
  return { gameid: game.gameid, typ: "Open" };
};
