import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { everyWhileVisible } from "./utils/whileVisible";
import { urlParam, useUrlDay, useUrlState, useUrlSync } from "./utils/urlState";
import QuickDates from "./components/QuickDates";
import UserHeader from "./components/UserHeader";
import { Button, DatePicker, Popconfirm, Select, Tag, message, Segmented } from "antd";
import { PauseOutlined, CaretRightOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import InsertHistoryEditor, { type LineIssueKind } from "./InsertHistoryEditor";
import { useAssignments } from "./QueuedGroups";
import QueueSearch from "./QueueSearch";
import { breakAfterBrackets } from "./utils/brackets";
import HistoryModal, { type HistoryMessage } from "./components/HistoryModal";
import { fetchMessageHistory } from "./utils/messageHistory";
import { useHolidays } from "./utils/useHolidays";
import PanaButtons from "./components/PanaButtons";
import { apiClient } from "./utils/api";
import { businessDate, gameTimes, slotOf, type ResultTimes, type Typ } from "./utils/queue";
import { HEADER_RE, MESSAGE_END, mappingFor, parseBets, type BetType } from "./utils/betParser";
import { useUserStore } from "./store/store";
import { searchProps } from "./utils/selectSearch";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import "./InsertHistory.css";
import "./QueuedMessages.css";

interface Entry {
  id: number;
  at: string;
  text: string;
}
interface Saved {
  gameid: number;
  typ: Typ | `${Typ} images`;
  saved_at: string;
}
// What is in the box, and the messages it was built from.
interface Draft {
  text: string;
  ids: number[];
}

const EMPTY: Draft = { text: "", ids: [] };
type Kind = "Messages" | "Images";
// the server stores a picture's bets between these marker lines
const kindOf = (e: { text: string }): Kind => (/^====== image(-\d+)? ======/.test(e.text) ? "Images" : "Messages");
// Boxes are held in memory only: switching tabs or pages keeps your edits, but a reload rebuilds each
// box from the server. Only Update counts as done, never merely having been shown.
const drafts = new Map<string, Draft>();
try {
  // boxes an older version kept in the browser
  Object.keys(localStorage)
    .filter((k) => k.startsWith("queue-box"))
    .forEach((k) => localStorage.removeItem(k));
} catch {
  // private window: nothing was kept
}

// only ever adds after what is there, so edits and the cursor are left alone
const LAST = "queue-last";
const lastOpen = (): { source: string | null; gameid: number | null; typ: Typ | null } => {
  const source = urlParam("source");
  const half = urlParam("typ");
  if (source) return { source, gameid: Number(urlParam("game")) || null, typ: half === "Close" ? "Close" : half === "Open" ? "Open" : null };
  try {
    return { source: null, gameid: null, typ: null, ...JSON.parse(sessionStorage.getItem(LAST) || "{}") };
  } catch {
    return { source: null, gameid: null, typ: null };
  }
};

const join = (a: string, b: string) => (a.trim() ? `${a}${a.endsWith("\n") ? "" : "\n"}${b}` : b);
// done here as well as in the box, so totals and search see messages the way the box shows them
const clean = (text: string) =>
  breakAfterBrackets(
    text
      .split(/\r?\n/)
      .map((line) => line.replace(HEADER_RE, ""))
      .join("\n")
  );

// The Insert page fed by one growing document per source group. New messages are added at the end
// of the box; Pause holds them back while editing.
const QueueInsert: React.FC = () => {
  useDocumentTitle("Queue Insert");
  const assignments = useAssignments();
  const { userId } = useUserStore();
  const [remembered] = useState(lastOpen);
  const [source, setSource] = useState<string | null>(remembered.source);
  const [typ, setTyp] = useState<Typ>("Open");
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [types, setTypes] = useState<BetType[]>([]);
  const [day, setDay] = useUrlDay("date", () => dayjs(businessDate()));
  const date = day.format("YYYY-MM-DD");
  const [server, setServer] = useState<{ key: string; entries: Entry[]; saved: Saved[]; results: ResultTimes[] }>({ key: "", entries: [], saved: [], results: [] });
  // set while the half still has to be picked from the results, which arrive after the games
  const pickHalf = useRef(false);
  const [gameid, setGameid] = useState<number | null>(null);
  const [kind, setKind] = useUrlState<Kind>("tab", "Messages", (t) => (t === "Images" ? "Images" : "Messages"));
  // each tab has its own box; the Messages one keeps the name it always had
  const key = source && gameid ? `${date}|${gameid}|${typ}|${source}${kind === "Images" ? "|images" : ""}` : null;

  const [state, setState] = useState<{ key: string | null; draft: Draft; waiting: number }>({ key: null, draft: EMPTY, waiting: 0 });
  const draft = state.key === key ? state.draft : EMPTY;

  // nothing is written until the screen has settled on a pick
  useUrlSync({ source: source ?? undefined, game: gameid ?? undefined, typ: gameid ? typ : undefined });

  // this group's games, earliest first
  const assigned = useMemo(
    () =>
      assignments.list
        .filter((a) => a.source_group === source && a.gameid !== null)
        .flatMap((a) => {
          const g = assignments.games.find((x) => x.gameid === a.gameid);
          return g ? [{ gameid: g.gameid, name: g.gamename, description: g.gamedescription, groupid: a.groupid }] : [];
        })
        .sort((a, b) => String(a.description).localeCompare(String(b.description))),
    [assignments.list, assignments.games, source]
  );
  const games = useRef(assigned);
  games.current = assigned;
  const gamesKey = assigned.map((g) => `${g.gameid}:${g.description}`).join(",");
  const game = assigned.find((g) => g.gameid === gameid);
  const group = assignments.groups.find((g) => g.id === game?.groupid);
  const description = game?.description;
  const closedOn = useHolidays();
  const holiday = closedOn(game?.gameid, date);
  const holidayMessage = holiday ? `Holiday — ${game?.name.trim()} is closed on ${day.format("dddd")}s. Nothing can be entered for it.` : null;

  useEffect(() => {
    apiClient
      .get<{ gameid: number; gamename: string }[]>("/types")
      .then((res) => setTypes(res.data.map((t) => ({ typeid: t.gameid, typename: t.gamename.toLowerCase() }))))
      .catch(() => message.error("Failed to fetch types"));
  }, []);

  useEffect(() => {
    const own = assignments.list.find((a) => a.gameid !== null);
    if (!source && own) setSource(own.source_group);
  }, [source, assignments.list]);

  // start on the game and half the clock is in
  useEffect(() => {
    if (games.current.length === 0) return; // not loaded yet
    const now = slotOf(games.current, new Date().toISOString());
    const kept = remembered.source === source && games.current.some((g) => g.gameid === remembered.gameid);
    setGameid(kept ? remembered.gameid : now?.gameid ?? games.current[0].gameid);
    if (kept && remembered.typ) setTyp(remembered.typ);
    else {
      pickHalf.current = true;
      if (now) setTyp(now.typ);
    }
  }, [source, gamesKey, remembered]);

  useEffect(() => {
    if (source && gameid) sessionStorage.setItem(LAST, JSON.stringify({ source, gameid, typ }));
  }, [source, gameid, typ]);

  useEffect(() => {
    setState({ key, draft: (key && drafts.get(`${userId}|${key}`)) || EMPTY, waiting: 0 });
  }, [key, userId]);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const pull = useCallback(async () => {
    // without the game times a message cannot be put in Open or Close
    if (!key || !source || !gamesKey) return;
    const { data } = await apiClient.get<{ entries: Entry[]; saved?: Saved[]; results?: ResultTimes[] }>("/queue-doc", { params: { date, group: source } });
    // only a changed list is stored: storing it again would re-read every bet on each poll
    const next = { key: `${date}|${source}`, entries: data.entries, saved: data.saved ?? [], results: data.results ?? [] };
    setServer((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    const latest = next.results;
    setState((s) => {
      if (s.key !== key) return s;
      let next = s.draft;
      const ofKind = data.entries.filter((e) => kindOf(e) === kind);
      const mine = ofKind.filter((e) => {
        const slot = slotOf(games.current, e.at, latest);
        return slot?.gameid === gameid && slot.typ === typ;
      });
      const mineIds = new Set(mine.map((e) => e.id));
      // part of the box was saved on another screen, expired, or moved by a corrected result:
      // start again from what is left
      if (next.ids.some((id) => !mineIds.has(id))) next = EMPTY;
      const have = new Set(next.ids);
      const fresh = mine.filter((e) => !have.has(e.id));
      if (pausedRef.current || fresh.length === 0) return next === s.draft && s.waiting === fresh.length ? s : { ...s, draft: next, waiting: fresh.length };
      next = { text: fresh.reduce((text, e) => join(text, `${clean(e.text).replace(/\n+$/, "")}\n${MESSAGE_END}\n`), next.text), ids: [...next.ids, ...fresh.map((e) => e.id)] };
      return { ...s, draft: next, waiting: 0 };
    });
  }, [key, source, date, typ, gameid, gamesKey, kind]);

  useEffect(() => {
    if (state.key !== key) return;
    pull().catch(() => undefined);
    return everyWhileVisible(() => pull().catch(() => undefined), 3000);
  }, [pull, paused, state.key, key]);

  useEffect(() => {
    if (state.key) drafts.set(`${userId}|${state.key}`, state.draft);
  }, [state.key, state.draft, userId]);

  // only the box it was typed in may change
  const setText = (text: string) => setState((s) => (s.key === key ? { ...s, draft: { ...s.draft, text } } : s));

  // a search result being looked for in the box
  const [target, setTarget] = useState<{ id: number; text: string; terms: string[] } | null>(null);
  const [reveal, setReveal] = useState<{ key: string | null; from: number; to: number; n: number } | null>(null);
  useEffect(() => {
    if (!target || state.key !== key || !draft.ids.includes(target.id)) return;
    // the box holds its messages in order, so walk them: the same text may occur more than once
    const texts = new Map(server.entries.map((e) => [e.id, clean(e.text)]));
    let from = -1;
    let to = -1;
    let position = 0;
    for (const id of draft.ids) {
      const text = id === target.id ? clean(target.text) : texts.get(id);
      const at = text ? draft.text.indexOf(text, position) : -1;
      if (id === target.id) {
        if (at >= 0) [from, to] = [at, at + (text as string).length];
        break;
      }
      if (at >= 0) position = at + (text as string).length;
    }
    // edited since it arrived: settle for a line holding what was searched
    if (from < 0) {
      const lower = draft.text.toLowerCase();
      const term = target.terms.find((t) => lower.includes(t.toLowerCase()));
      if (term) [from, to] = [lower.indexOf(term.toLowerCase()), lower.indexOf(term.toLowerCase()) + term.length];
    }
    if (from >= 0) setReveal({ key, from, to, n: Date.now() });
    else message.info("That message's text is no longer in the box.");
    setTarget(null);
  }, [target, key, state.key, draft, server]);

  // the result may not be in the box at all, e.g. while paused
  useEffect(() => {
    if (!target) return;
    const timer = window.setTimeout(() => {
      message.info(pausedRef.current ? "Press Resume to bring that message into the box." : "That message is not in the box.");
      setTarget(null);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [target]);

  // the messages already saved for this game and group, as on the Insert page
  const [history, setHistory] = useState<{ open: boolean; messages: HistoryMessage[] }>({ open: false, messages: [] });
  const [historyLoading, setHistoryLoading] = useState(false);
  const showHistory = async () => {
    if (!game || !group) return;
    setHistoryLoading(true);
    try {
      const messages = await fetchMessageHistory({ userId, gameid: game.gameid, groupid: group.id, date, gamedescription: game.description });
      setHistory({ open: true, messages });
    } catch {
      message.error("Failed to fetch history");
    }
    setHistoryLoading(false);
  };

  const insertLine = (line: string) =>
    setState((s) => (s.key === key ? { ...s, draft: { ...s.draft, text: join(s.draft.text, line) } } : s));

  const results = server.key === `${date}|${source}` ? server.results : [];
  const result = results.find((r) => r.gameid === gameid);

  useEffect(() => {
    if (!pickHalf.current || server.key !== `${date}|${source}`) return;
    pickHalf.current = false;
    const now = slotOf(games.current, new Date().toISOString(), server.results);
    if (now && now.gameid === gameid) setTyp(now.typ);
  }, [server, date, source, gameid]);

  const parsed = useMemo(() => parseBets(draft.text, { typ, types }), [draft.text, typ, types]);
  const entries = Object.values(parsed.grouped).flat();
  const issues = [...parsed.invalids, ...parsed.ambigs];
  const issueMap = useMemo(() => {
    const map = new Map<string, LineIssueKind>();
    parsed.invalids.forEach((l) => map.set(l.raw.trim(), "invalid"));
    parsed.ambigs.forEach((l) => !map.has(l.raw.trim()) && map.set(l.raw.trim(), "ambig"));
    parsed.filleds.forEach((l) => !map.has(l.raw.trim()) && map.set(l.raw.trim(), "filled"));
    return map;
  }, [parsed]);
  const total = entries.reduce((sum, e) => sum + e.amount, 0);
  const times = gameTimes(description);
  const number = new Intl.NumberFormat("en-IN");
  // the total of everything not yet saved, for each half
  const totals = useMemo(() => {
    const result: Record<Typ, number> = { Open: 0, Close: 0 };
    if (server.key !== `${date}|${source}`) return result;
    (["Open", "Close"] as Typ[]).forEach((t) => {
      const text = server.entries
        .filter((e) => {
          const slot = slotOf(games.current, e.at, server.results);
          return kindOf(e) === kind && slot?.gameid === gameid && slot.typ === t;
        })
        .map((e) => clean(e.text))
        .join("\n");
      result[t] = Object.values(parseBets(text, { typ: t, types }).grouped).flat().reduce((sum, e) => sum + e.amount, 0);
    });
    return result;
  }, [server, date, source, gameid, gamesKey, types, kind]);
  // messages of each kind waiting for this game and half, so the other tab is not forgotten
  const count = (k: Kind) =>
    server.key !== `${date}|${source}`
      ? 0
      : server.entries.filter((e) => {
          const slot = slotOf(games.current, e.at, server.results);
          return kindOf(e) === k && slot?.gameid === gameid && slot.typ === typ;
        }).length;

  const lastSaved = server.key === `${date}|${source}` ? server.saved.find((c) => c.gameid === gameid && c.typ === (kind === "Images" ? `${typ} images` : typ)) : undefined;

  // why Update is greyed out
  const blocked = holidayMessage
    ? holidayMessage
    : !source
    ? "Choose a WhatsApp group."
    : result?.close_at && draft.ids.length === 0
    ? "This game is closed: the Close result is in."
    : !game || !group
      ? "Choose a game. If none is listed, assign this group under Group assignments."
      : entries.length === 0
          ? "No bets in the box."
          : issues.length > 0
            ? "Fix the marked lines first."
            : null;

  const save = async () => {
    if (!key || !source || !game || !group) return;
    const sent = draft;
    setSaving(true);
    try {
      if (sent.ids.length === 0) {
        // typed or pasted text with no queue messages behind it: a normal insert
        const createdat = dayjs().format("YYYY-MM-DD HH:mm:ss");
        await apiClient.post("/createorupdatedata", {
          data: entries.map((e) => ({
            flag: "I", createdat, number: e.number, gameid: game.gameid, game: game.name, typeid: e.typeid, type: e.type,
            amount: e.amount, uid: userId, group: group.id, grpname: group.groupname, gamedate: date,
          })),
          messageData: { createdat, gameid: game.gameid, uid: userId, group: group.id, gamedate: date, message: sent.text },
        });
      } else await apiClient.post("/queue-doc/save", {
        date,
        group: source,
        gameid,
        typ,
        kind,
        ids: sent.ids,
        message: sent.text,
        data: entries.map((e) => ({ number: e.number, typeid: e.typeid, type: e.type, amount: e.amount })),
      });
      // keep whatever arrived while saving
      const gone = new Set(sent.ids);
      setState((s) => (s.key === key ? { ...s, draft: { text: s.draft.text.slice(sent.text.length).replace(/^\n+/, ""), ids: s.draft.ids.filter((id) => !gone.has(id)) } } : s));
      message.success("Updated");
    } catch (error) {
      const response = (error as { response?: { status?: number; data?: { message?: string } } }).response;
      message.error(response?.data?.message || "Failed to update");
      if (response?.status === 409) setState((s) => (s.key === key ? { ...s, draft: EMPTY } : s));
    }
    await pull().catch(() => undefined);
    setSaving(false);
  };

  return (
    <div className="insert-history-page queue-insert">
      <UserHeader />
      <div className="queued-toolbar">
        <h2>Queue Insert</h2>
        <Select {...searchProps} showSearch optionFilterProp="label" placeholder="WhatsApp group" value={source} onChange={setSource} className="history-toolbar__select queue-insert__select"
          options={[...new Set(assignments.list.filter((a) => a.gameid !== null).map((a) => a.source_group))].map((name) => ({ value: name, label: name }))} />
        <DatePicker value={day} format="DD-MM-YYYY" allowClear={false} onChange={(d) => d && setDay(d)} disabledDate={(d) => d.isAfter(dayjs(businessDate()), "day")} />
        <QuickDates today={businessDate()} onPick={setDay} />
        <Select<number> aria-label="Game" placeholder="Game" options={assigned.map((g) => ({ value: g.gameid, label: g.name.trim() }))} value={gameid} onChange={setGameid} disabled={assigned.length === 0} className="history-toolbar__select queue-insert__select" />
        <Select<Typ> aria-label="Open or Close" options={(["Open", "Close"] as Typ[]).map((t) => ({ value: t, label: `${t} · ${number.format(totals[t])}` }))} value={typ} onChange={setTyp} style={{ minWidth: 150 }} />
        <Button type={paused ? "primary" : "default"} icon={paused ? <CaretRightOutlined /> : <PauseOutlined />} onClick={() => setPaused((p) => !p)} disabled={!source}>
          {paused ? "Resume" : "Pause"}
        </Button>
        <QueueSearch
          date={date}
          source={source}
          place={(found) => {
            const slot = slotOf(games.current, found.at, results);
            if (!slot) return `After the Close result · ${kindOf(found)}`;
            const name = games.current.find((g) => g.gameid === slot?.gameid)?.name.trim();
            return [name, slot?.typ, kindOf(found)].filter(Boolean).join(" · ");
          }}
          onOpen={(found, terms) => {
            setTarget({ id: found.id, text: found.text, terms });
            const slot = slotOf(games.current, found.at, results);
            if (slot) {
              setGameid(slot.gameid);
              setTyp(slot.typ);
            }
            setKind(kindOf(found));
          }}
        />
        <Button onClick={showHistory} loading={historyLoading} disabled={!game || !group}>
          History
        </Button>
        {paused ? <Tag color="orange">Paused · {state.waiting} waiting</Tag> : <Tag color="green">Live</Tag>}
      </div>
      <p className="queued-times">
        {!source
          ? "Assign a WhatsApp group under Group assignments to see its messages."
          : game && group
            ? `Saves to ${game.name.trim()} / ${group.groupname}${times ? ` · ${times.open} to ${times.close}` : ""} · ${
                result?.close_at
                  ? "Close result is in: this game is closed"
                  : result?.open_at
                    ? "Open result is in: new messages go to Close"
                    : "Open result not in yet: messages stay in Open"
              }`
            : "This group has no game and group assigned, so its messages are not shown. Assign it under Group assignments."}
      </p>

      <Segmented<Kind>
        className="queue-insert__tabs"
        value={kind}
        onChange={setKind}
        options={(["Messages", "Images"] as Kind[]).map((k) => ({ value: k, label: `${k} (${count(k)})` }))}
      />

      <HistoryModal open={history.open} messages={history.messages} typ={typ} onClose={() => setHistory((h) => ({ ...h, open: false }))}
        onRefresh={showHistory}
      />

      <div className="queue-insert__grid">
        <div className="input-section">
          <div className={`input-shell ${parsed.invalids.length > 0 ? "input-shell--error" : ""} ${holiday ? "input-shell--locked" : ""}`} data-blocker={holidayMessage ?? undefined}>
            <InsertHistoryEditor breakAfterBrackets key={key ?? "none"} reveal={reveal?.key === key ? reveal : null} value={draft.text} onValueChange={(value) => setText(value)} issueMap={issueMap} onPasteImages={() => undefined} className="input-editor" disabled={!source || holiday} />
          </div>
          <PanaButtons disabled={!key || holiday} onInsert={insertLine} />
          <div className="entry-total">
            <span>Total</span>
            <strong>{new Intl.NumberFormat("en-IN").format(total)}</strong>
            <small>{entries.length} entries</small>
          </div>
          {draft.ids.length > 0 ? (
            <Button type="primary" onClick={save} loading={saving} disabled={blocked !== null}>
              Update
            </Button>
          ) : (
            <Popconfirm
              title={`Add ${entries.length} entries (${number.format(total)}) to ${game?.name.trim()} / ${group?.groupname}?`}
              description="This text is not linked to waiting messages. Check it is not already in History."
              okText="Update"
              onConfirm={save}
              disabled={blocked !== null}
              getPopupContainer={() => document.body}
            >
              <Button type="primary" loading={saving} disabled={blocked !== null}>
                Update
              </Button>
            </Popconfirm>
          )}
          {blocked && <div className="queued-times">{blocked}</div>}
          {draft.ids.length > 0 && (
            <div className="queued-times">
              Update adds the bets shown here and marks the {draft.ids.length} message{draft.ids.length > 1 ? "s" : ""} in this box as saved, including any lines you took out.
            </div>
          )}
          {lastSaved && <div className="queued-times">Last updated at {dayjs(lastSaved.saved_at).format("hh:mm A")}</div>}
          {issues.length > 0 && <div className="queued-card__issue">{issues.length} line{issues.length > 1 ? "s" : ""} to fix before updating:</div>}
          {issues.slice(0, 8).map((l, n) => (
            <div key={n} className="queued-card__issue">
              Line {l.line + 1} “{l.raw.trim()}”: {l.reason}
            </div>
          ))}
        </div>

        <div className="table-section">
          {Object.entries(parsed.grouped).map(([length, numbers]) =>
            numbers.length === 0 ? null : (
              <div className="group" key={length}>
                <h3 className="group-header">
                  <span className="group-header__title">{mappingFor(Number(length), typ, types)?.typename.toUpperCase()}</span>
                  <span className="group-total">{new Intl.NumberFormat("en-IN").format(numbers.reduce((s, e) => s + e.amount, 0))}</span>
                </h3>
                <div className="scroll-container">
                  {numbers.map((e, n) => (
                    <div key={n} className="queue-row">
                      <span>{e.number}</span>
                      <span>{e.amount}</span>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};

export default QueueInsert;
