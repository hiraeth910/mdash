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

// Which of a group's games a message belongs to, and whether it is Open or Close. Games do not
// overlap: each takes what comes after the one before it, up to shortly after its own close.
export const slotOf = (games: { gameid: number; description?: string }[], sentAt: string): Slot | null => {
  const timed = games
    .flatMap((g) => {
      const times = gameTimes(g.description);
      if (!times) return [];
      const at = (t: string) => fromOne(Number(t.split(":")[0]), Number(t.split(":")[1]));
      return [{ gameid: g.gameid, open: at(times.open), close: at(times.close) }];
    })
    .sort((a, b) => a.close - b.close);
  if (timed.length === 0) return null;
  const ist = new Date(new Date(sentAt).getTime() + 330 * 60000);
  const minute = fromOne(ist.getUTCHours(), ist.getUTCMinutes());
  const game =
    timed.find((g, i) => minute < Math.min(g.close + GRACE, timed[i + 1]?.open ?? 1440)) ?? timed[timed.length - 1];
  return { gameid: game.gameid, typ: minute < game.open ? "Open" : "Close" };
};
