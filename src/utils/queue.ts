import { useCallback, useEffect, useRef, useState } from "react";
import { message } from "antd";
import { apiClient } from "./api";
import { HEADER_RE, parseBets, type BetType } from "./betParser";
import { fillWithNextValue } from "./helpter";

export type Typ = "Open" | "Close";

// A game's description holds its two times, e.g. "13:30-14:30" (IST). Before the first a message
// is Open, before the second Close, after that the game is closed (null). Mirrors the server.
export const gameTimes = (description?: string) => {
  const m = String(description || "").match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  return m ? { open: `${m[1]}:${m[2]}`, close: `${m[3]}:${m[4]}` } : null;
};

export const typAt = (description: string | undefined, sentAt: string): Typ | null => {
  const times = gameTimes(description);
  if (!times) return null;
  const minutes = (t: string) => Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]);
  const ist = new Date(new Date(sentAt).getTime() + 330 * 60000);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  if (minute < minutes(times.open)) return "Open";
  return minute < minutes(times.close) ? "Close" : null;
};

export interface Queued {
  id: number;
  message: string;
  received_at: string;
  status: "pending" | "processing" | "inserted";
  edited_message: string | null;
  inserted_message_id: number | null;
  source_group: string | null;
  sender: string | null;
  auto_note: string | null;
}

// Same clean-up Insert History applies to pasted text.
export const prepare = (raw: string) => {
  const cleaned = raw
    .split(/\r?\n/)
    .map((line) => line.replace(HEADER_RE, ""))
    .join("\n");
  return /^[0-9A-Za-z]+[=\-+:;,.xX]$/m.test(cleaned) ? fillWithNextValue(cleaned, -1) : cleaned;
};

export const read = (text: string, typ: Typ, types: BetType[]) => {
  const result = parseBets(text, { typ, types });
  const entries = Object.values(result.grouped).flat();
  const issues = [...result.invalids, ...result.ambigs];
  return { ...result, entries, issues, clean: entries.length > 0 && issues.length === 0 };
};

export function useBetTypes() {
  const [types, setTypes] = useState<BetType[] | null>(null);
  useEffect(() => {
    apiClient
      .get<{ gameid: number; gamename: string }[]>("/types")
      .then((res) => setTypes(res.data.map((t) => ({ typeid: t.gameid, typename: t.gamename.toLowerCase() }))))
      .catch(() => message.error("Failed to fetch types"));
  }, []);
  return types;
}

// One day's queue, newest first: refreshed every few seconds, older pages on demand.
export function useQueuedDay(date: string) {
  const [items, setItems] = useState<Queued[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const current = useRef(date);
  current.current = date;

  const merge = useCallback((rows: Queued[]) => {
    setItems((prev) => {
      const byId = new Map(prev.map((r) => [r.id, r]));
      rows.forEach((r) => byId.set(r.id, r));
      return [...byId.values()].sort((a, b) => b.id - a.id);
    });
  }, []);

  const load = useCallback(
    async (params: { before?: number; limit?: number } = {}) => {
      const res = await apiClient.get<{ items: Queued[]; hasMore: boolean }>("/queued-messages", { params: { date, ...params } });
      if (current.current !== date) return; // the day was changed while loading
      merge(res.data.items);
      // a refresh of the newest rows says nothing about older pages
      if (!params.limit) setHasMore(res.data.hasMore);
    },
    [date, merge]
  );

  useEffect(() => {
    setItems([]);
    setHasMore(false);
    setLoading(true);
    load()
      .catch((err) => message.error(err?.response?.data?.message || "Failed to load queued messages"))
      .finally(() => setLoading(false));
    const timer = window.setInterval(() => load({ limit: 100 }).catch(() => undefined), 7000);
    return () => window.clearInterval(timer);
  }, [load]);

  return { items, hasMore, loading, load, merge };
}

export async function addQueued(item: {
  id: number;
  message: string;
  data: { number: string; typeid?: number; type: string; amount: number }[];
  gameid?: number;
  groupid?: number;
  typ?: Typ;
}[]) {
  const res = await apiClient.post<{ results: { id: number; ok: boolean; messageId?: number; error?: string }[] }>("/queued-messages/insert", { items: item });
  return res.data.results;
}
