export type Typ = "Open" | "Close";

// A game's description holds its two times, e.g. "13:30-14:30" (IST).
export const gameTimes = (description?: string) => {
  const m = String(description || "").match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  return m ? { open: `${m[1]}:${m[2]}`, close: `${m[3]}:${m[4]}` } : null;
};

// Sent before the open time it belongs to the Open document, otherwise to Close (late ones too).
export const typOfMessage = (description: string | undefined, sentAt: string): Typ => {
  const times = gameTimes(description);
  if (!times) return "Open";
  const [h, m] = times.open.split(":").map(Number);
  const ist = new Date(new Date(sentAt).getTime() + 330 * 60000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes() < h * 60 + m ? "Open" : "Close";
};
