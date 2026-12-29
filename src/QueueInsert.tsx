import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Segmented, Select, Tag, message } from "antd";
import { PauseOutlined, CaretRightOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import InsertHistoryEditor, { type LineIssueKind } from "./InsertHistoryEditor";
import { useAssignments } from "./QueuedGroups";
import { apiClient } from "./utils/api";
import { gameTimes, typOfMessage, type Typ } from "./utils/queue";
import { HEADER_RE, mappingFor, parseBets, type BetType } from "./utils/betParser";
import { useUserStore } from "./store/store";
import { searchProps } from "./utils/selectSearch";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import "./InsertHistory.css";
import "./QueuedMessages.css";

interface Doc {
  fileId: string | null;
  entries: { seq: number; at: string; text: string }[];
  saved: Record<Typ, number>;
}
// What is in the box, and the last message already put there.
interface Draft {
  text: string;
  seq: number;
  fileId: string | null;
}

const EMPTY: Draft = { text: "", seq: 0, fileId: null };
const PREFIX = "queue-draft:";

// Kept in this browser so a reload does not lose edits; dropped after a day.
const loadDraft = (key: string): Draft => {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(PREFIX + key) || "{}") };
  } catch {
    return EMPTY;
  }
};
const storeDraft = (key: string, draft: Draft) => {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(PREFIX) && !k.startsWith(PREFIX + dayjs().format("YYYY-MM-DD")))
      .forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(PREFIX + key, JSON.stringify(draft));
  } catch {
    // private window or full storage: the draft just is not kept
  }
};

const join = (a: string, b: string) => (a.trim() ? `${a.replace(/\n+$/, "")}\n${b}` : b);
const clean = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(HEADER_RE, ""))
    .join("\n");

// The Insert page fed by one growing document per source group. New messages are added at the end
// of the box; Pause holds them back while editing.
const QueueInsert: React.FC = () => {
  useDocumentTitle("Queue Insert");
  const { userId } = useUserStore();
  const assignments = useAssignments();
  const [source, setSource] = useState<string | null>(null);
  const [typ, setTyp] = useState<Typ>("Open");
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [types, setTypes] = useState<BetType[]>([]);
  const date = dayjs().format("YYYY-MM-DD");
  const key = source ? `${date}|${typ}|${source}` : null;

  const [state, setState] = useState<{ key: string | null; draft: Draft; waiting: number }>({ key: null, draft: EMPTY, waiting: 0 });
  const draft = state.key === key ? state.draft : EMPTY;

  const found = assignments.list.find((a) => a.source_group === source);
  const game = assignments.games.find((g) => g.gameid === found?.gameid);
  const group = assignments.groups.find((g) => g.id === found?.groupid);
  const description = game?.gamedescription;

  useEffect(() => {
    apiClient
      .get<{ gameid: number; gamename: string }[]>("/types")
      .then((res) => setTypes(res.data.map((t) => ({ typeid: t.gameid, typename: t.gamename.toLowerCase() }))))
      .catch(() => message.error("Failed to fetch types"));
  }, []);

  useEffect(() => {
    if (!source && assignments.list.length) setSource(assignments.list[0].source_group);
  }, [source, assignments.list]);

  // start on whichever half the clock is in
  useEffect(() => {
    if (description) setTyp(typOfMessage(description, new Date().toISOString()));
  }, [source, description]);

  useEffect(() => {
    setState({ key, draft: key ? loadDraft(key) : EMPTY, waiting: 0 });
  }, [key]);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const pull = useCallback(async () => {
    // without the game times a message cannot be put in Open or Close
    if (!key || !source || !description) return;
    const { data } = await apiClient.get<Doc>("/queue-doc", { params: { date, group: source } });
    setState((s) => {
      if (s.key !== key || !data.fileId) return s;
      let next = s.draft;
      // an expired and restarted file numbers from 1 again
      if (next.fileId !== data.fileId) next = { text: next.text, seq: 0, fileId: data.fileId };
      // saved from another screen: that text must not be saved twice
      if (data.saved[typ] > next.seq) next = { text: "", seq: data.saved[typ], fileId: data.fileId };
      const fresh = data.entries.filter((e) => e.seq > next.seq && typOfMessage(description, e.at) === typ);
      if (pausedRef.current || fresh.length === 0) return { ...s, draft: next, waiting: fresh.length };
      next = { ...next, text: fresh.reduce((text, e) => join(text, clean(e.text)), next.text), seq: fresh[fresh.length - 1].seq };
      return { ...s, draft: next, waiting: 0 };
    });
  }, [key, source, date, typ, description]);

  useEffect(() => {
    if (state.key !== key) return;
    pull().catch(() => undefined);
    const timer = window.setInterval(() => pull().catch(() => undefined), 3000);
    return () => window.clearInterval(timer);
  }, [pull, paused, state.key, key]);

  useEffect(() => {
    if (state.key) storeDraft(state.key, state.draft);
  }, [state.key, state.draft]);

  const setText = (text: string) => setState((s) => ({ ...s, draft: { ...s.draft, text } }));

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

  const save = async () => {
    if (!key || !game || !group || !source) return;
    const sent = draft;
    const createdat = dayjs().format("YYYY-MM-DD HH:mm:ss");
    setSaving(true);
    try {
      await apiClient.post("/createorupdatedata", {
        data: entries.map((e) => ({
          flag: "I",
          createdat,
          number: e.number,
          gameid: game.gameid,
          game: game.gamename,
          typeid: e.typeid,
          type: e.type,
          amount: e.amount,
          uid: userId,
          group: group.id,
          grpname: group.groupname,
          gamedate: date,
        })),
        messageData: { createdat, gameid: game.gameid, uid: userId, group: group.id, gamedate: date, message: sent.text },
      });
    } catch {
      message.error("Failed to save");
      setSaving(false);
      return;
    }
    // keep whatever arrived while saving
    setState((s) => (s.key === key ? { ...s, draft: { ...s.draft, text: s.draft.text.slice(sent.text.length).replace(/^\n+/, "") } } : s));
    message.success("Saved");
    try {
      if (sent.fileId) await apiClient.post("/queue-doc/saved", { date, group: source, typ, seq: sent.seq });
    } catch {
      message.warning("Saved, but the server did not record it. Do not clear this browser's data today.");
    }
    setSaving(false);
  };

  return (
    <div className="insert-history-page queue-insert">
      <div className="queued-toolbar">
        <h2>Queue Insert</h2>
        <Select {...searchProps} showSearch optionFilterProp="label" placeholder="WhatsApp group" value={source} onChange={setSource} style={{ minWidth: 240 }}
          options={assignments.list.map((a) => ({ value: a.source_group, label: a.source_group }))} />
        <Segmented<Typ> options={["Open", "Close"]} value={typ} onChange={setTyp} />
        <Button type={paused ? "primary" : "default"} icon={paused ? <CaretRightOutlined /> : <PauseOutlined />} onClick={() => setPaused((p) => !p)} disabled={!source}>
          {paused ? "Resume" : "Pause"}
        </Button>
        {paused ? <Tag color="orange">Paused · {state.waiting} waiting</Tag> : <Tag color="green">Live</Tag>}
      </div>
      <p className="queued-times">
        {!source
          ? "No messages yet."
          : game && group
            ? `Saves to ${game.gamename.trim()} / ${group.groupname}${times ? ` · Open before ${times.open}, Close from then on` : ""}`
            : "This group has no game and group assigned, so its messages are not shown. Assign it under Group assignments."}
      </p>

      <div className="queue-insert__grid">
        <div className="input-section">
          <div className={`input-shell ${parsed.invalids.length > 0 ? "input-shell--error" : ""}`}>
            <InsertHistoryEditor value={draft.text} onValueChange={(value) => setText(value)} issueMap={issueMap} onPasteImages={() => undefined} className="input-editor" disabled={!source} />
          </div>
          <div className="entry-total">
            <span>Total</span>
            <strong>{new Intl.NumberFormat("en-IN").format(total)}</strong>
            <small>{entries.length} entries</small>
          </div>
          <Button type="primary" onClick={save} loading={saving} disabled={!game || !group || entries.length === 0 || issues.length > 0}>
            Save
          </Button>
          {issues.length > 0 && <div className="queued-card__issue">{issues.length} line{issues.length > 1 ? "s" : ""} to fix before saving:</div>}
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
