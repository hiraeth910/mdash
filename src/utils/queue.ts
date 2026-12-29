export type Typ = "Open" | "Close";

// A game's description holds its two times, e.g. "13:30-14:30" (IST).
export const gameTimes = (description?: string) => {
  const m = String(description || "").match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  return m ? { open: `${m[1]}:${m[2]}`, close: `${m[3]}:${m[4]}` } : null;
};

// A day runs 1am to 1am IST, so this is the date the box belongs to just after midnight too.
export const businessDate = (now = new Date()) => new Date(now.getTime() + 270 * 60000).toISOString().slice(0, 10);

// Sent before the open time it belongs to the Open document, otherwise to Close (late ones too).
export const typOfMessage = (description: string | undefined, sentAt: string): Typ => {
  const times = gameTimes(description);
  if (!times) return "Open";
  const [h, m] = times.open.split(":").map(Number);
  const ist = new Date(new Date(sentAt).getTime() + 330 * 60000);
  if (ist.getUTCHours() < 1) return "Close"; // just after midnight: late for the day before
  return ist.getUTCHours() * 60 + ist.getUTCMinutes() < h * 60 + m ? "Open" : "Close";
};
