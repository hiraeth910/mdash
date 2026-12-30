import dayjs from "dayjs";
import { apiClient } from "./api";
import { gameTimes, type Typ } from "./queue";

export interface HistoryMessage {
  id: number;
  created_at: string;
  message: string;
  // "both": one save that holds Open and Close entries
  typ?: Typ | "both";
}

const CLOSE_TYPES = [7, 9]; // close and close pana; the rest are saved under Open
const second = (at: string | Date) => dayjs(at).format("YYYY-MM-DD HH:mm:ss");
// minutes of a day that starts at 1am
const fromOne = (h: number, m: number) => (h * 60 + m + 1380) % 1440;

interface Query {
  userId: number | null;
  gameid: number;
  groupid: number;
  date: string;
  gamedescription?: string;
}

// The saved messages of a game, group and day, each marked Open or Close. A message and its
// entries are saved with the same time, so the entries say which it was; where none match (they
// were deleted), the game's open time decides.
export const fetchMessageHistory = async ({ userId, gameid, groupid, date, gamedescription }: Query): Promise<HistoryMessage[]> => {
  const [messages, entries] = await Promise.all([
    apiClient.post<HistoryMessage[]>("/get/messages", { gameid, userid: userId, groupid, date }),
    apiClient.post<{ history_created_at: string; history_type_id: number }[]>("/history-by-uid", { uid: userId, game: gameid, date, gid: groupid }),
  ]);
  const saved = new Map<string, Typ | "both">();
  entries.data.forEach((e) => {
    const key = second(e.history_created_at);
    const typ: Typ = CLOSE_TYPES.includes(e.history_type_id) ? "Close" : "Open";
    saved.set(key, saved.has(key) && saved.get(key) !== typ ? "both" : typ);
  });
  const open = gameTimes(gamedescription)?.open;
  const openAt = open ? fromOne(Number(open.split(":")[0]), Number(open.split(":")[1])) : null;
  const typOf = (at: string): Typ | "both" => {
    const exact = [0, 1, -1].map((s) => saved.get(second(dayjs(at).add(s, "second").toDate()))).find(Boolean);
    if (exact) return exact;
    const time = dayjs(at);
    return openAt !== null && fromOne(time.hour(), time.minute()) >= openAt ? "Close" : "Open";
  };
  return [...messages.data]
    .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    .map((m) => ({ ...m, typ: typOf(m.created_at) }));
};
