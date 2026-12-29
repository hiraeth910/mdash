import React, { useEffect, useMemo, useState } from "react";
import { Button, DatePicker, Segmented, Select, Spin, Tag, message } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import InsertHistoryEditor, { type LineIssueKind } from "./InsertHistoryEditor";
import { useAssignments } from "./QueuedGroups";
import { addQueued, prepare, read, useBetTypes, typAt, useQueuedDay, type Queued, type Typ } from "./utils/queue";
import { mappingFor } from "./utils/betParser";
import { searchProps } from "./utils/selectSearch";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import "./InsertHistory.css";
import "./QueuedMessages.css";

// The Insert page, fed by the queue: pick a message on the left, check it, save.
const QueueInsert: React.FC = () => {
  useDocumentTitle("Queue Insert");
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [show, setShow] = useState<"Waiting" | "All">("Waiting");
  const { items, hasMore, loading, load, merge } = useQueuedDay(date.format("YYYY-MM-DD"));
  const types = useBetTypes();
  const assignments = useAssignments();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [gameid, setGameid] = useState<number | null>(null);
  const [groupid, setGroupid] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  // which stream of messages is shown, by their group assignment
  const [gameFilter, setGameFilter] = useState<number | null>(null);
  const [groupFilter, setGroupFilter] = useState<number | null>(null);

  const inStream = (i: Queued) => {
    if (gameFilter === null && groupFilter === null) return true;
    const to = assignments.list.find((a) => a.source_group === i.source_group);
    return !!to && (gameFilter === null || to.gameid === gameFilter) && (groupFilter === null || to.groupid === groupFilter);
  };
  const visible = items.filter((i) => inStream(i) && (show === "All" || i.status === "pending"));
  const selected = items.find((i) => i.id === selectedId) ?? null;

  const open = (item: Queued | null) => {
    setSelectedId(item?.id ?? null);
    setText(item ? item.edited_message ?? prepare(item.message) : "");
    const found = assignments.list.find((a) => a.source_group === item?.source_group);
    setGameid(found?.gameid ?? null);
    setGroupid(found?.groupid ?? null);
  };

  // a changed day or filter closes the message that may no longer be listed
  useEffect(() => open(null), [date, gameFilter, groupFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // the game's timings decide, from when the message was sent
  const game = assignments.games.find((g) => g.gameid === gameid);
  const timed = selected && game ? typAt(game.gamedescription, selected.received_at) : undefined;
  const [chosen, setChosen] = useState<Typ | null>(null);
  useEffect(() => setChosen(null), [selectedId]);
  const picked = chosen ?? timed;
  const typ: Typ = picked ?? "Open";
  const parsed = useMemo(() => read(text, typ, types ?? []), [text, typ, types]);
  const issueMap = useMemo(() => {
    const map = new Map<string, LineIssueKind>();
    parsed.invalids.forEach((l) => map.set(l.raw.trim(), "invalid"));
    parsed.ambigs.forEach((l) => !map.has(l.raw.trim()) && map.set(l.raw.trim(), "ambig"));
    parsed.filleds.forEach((l) => !map.has(l.raw.trim()) && map.set(l.raw.trim(), "filled"));
    return map;
  }, [parsed]);

  const done = !!selected && selected.status !== "pending";
  const assigned = !!selected && !!assignments.target(selected.source_group);
  const total = parsed.entries.reduce((sum, e) => sum + e.amount, 0);

  const save = async () => {
    if (!selected || !gameid || !groupid) return;
    setSaving(true);
    try {
      const [result] = await addQueued([
        {
          id: selected.id,
          message: text,
          gameid,
          groupid,
          typ: picked ?? undefined,
          data: parsed.entries.map((e) => ({ number: e.number, typeid: e.typeid, type: e.type, amount: e.amount })),
        },
      ]);
      if (!result.ok) {
        message.error(result.error || "Not saved");
        return;
      }
      message.success(`Saved · #${result.messageId}`);
      merge([{ ...selected, status: "inserted", edited_message: text, inserted_message_id: result.messageId ?? null }]);
      // the next one still waiting, oldest first
      open([...items].reverse().find((i) => inStream(i) && i.status === "pending" && i.id !== selected.id) ?? null);
    } catch {
      message.error("Saving failed. Check the message's status before trying again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="insert-history-page queue-insert">
      <div className="queued-toolbar">
        <h2>Queue Insert</h2>
        <DatePicker value={date} format="DD-MM-YYYY" allowClear={false} onChange={(d) => d && setDate(d)} disabledDate={(d) => d.isAfter(dayjs(), "day")} />
        <Select {...searchProps} showSearch allowClear optionFilterProp="label" placeholder="All games" value={gameFilter} onChange={(v) => setGameFilter(v ?? null)} style={{ minWidth: 180 }}
          options={assignments.games.map((g) => ({ value: g.gameid, label: g.gamename.trim() }))} />
        <Select {...searchProps} showSearch allowClear optionFilterProp="label" placeholder="All groups" value={groupFilter} onChange={(v) => setGroupFilter(v ?? null)} style={{ minWidth: 180 }}
          options={assignments.groups.map((g) => ({ value: g.id, label: g.groupname }))} />
      </div>

      <div className="queue-insert__grid">
        <div className="queue-viewer">
          <Segmented<"Waiting" | "All"> options={["Waiting", "All"]} value={show} onChange={setShow} block />
          {loading && <Spin />}
          {!loading && visible.length === 0 && <p className="queued-empty">No messages.</p>}
          {visible.map((i) => (
            <button type="button" key={i.id} className={`queue-viewer__item ${i.id === selectedId ? "is-selected" : ""}`} onClick={() => open(i)}>
              <span className="queue-viewer__head">
                {dayjs(i.received_at).format("hh:mm A")}
                {i.source_group && ` · ${i.source_group}`}
                {i.sender && ` · ${i.sender}`}
              </span>
              <span className="queue-viewer__text">{i.message}</span>
              {i.status === "inserted" ? <Tag color="green">Added · #{i.inserted_message_id}</Tag> : i.auto_note && <Tag color="orange">{i.auto_note}</Tag>}
            </button>
          ))}
          {hasMore && <Button onClick={() => load({ before: items[items.length - 1]?.id }).catch(() => message.error("Failed to load more"))}>Older messages</Button>}
        </div>

        <div className="input-section">
          <div className="queued-assign">
            <span>Add to</span>
        <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Game" value={gameid} onChange={setGameid} disabled={done} style={{ minWidth: 130 }}
          options={assignments.games.map((g) => ({ value: g.gameid, label: g.gamename.trim() }))} />
        <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Group" value={groupid} onChange={setGroupid} disabled={done} style={{ minWidth: 130 }}
          options={assignments.groups.map((g) => ({ value: g.id, label: g.groupname }))} />
        {timed !== undefined && !done && (
              <>
                <Segmented<Typ> options={["Open", "Close"]} value={picked ?? undefined} onChange={setChosen} />
                {timed === null && <Tag color="red">Sent after close</Tag>}
              </>
            )}
          </div>
          <div className={`input-shell ${parsed.invalids.length > 0 ? "input-shell--error" : ""}`}>
            <InsertHistoryEditor value={text} onValueChange={(value) => setText(value)} issueMap={issueMap} onPasteImages={() => undefined} className="input-editor" disabled={!selected || done} />
          </div>
          <div className="entry-total">
            <span>Total</span>
            <strong>{new Intl.NumberFormat("en-IN").format(total)}</strong>
            <small>{parsed.entries.length} entries</small>
          </div>
          {selected && !done && !assigned && (
            <div className="queued-card__issue">
              {selected.source_group ? `"${selected.source_group}" has no game and group assigned, so this cannot be saved.` : "This message has no group name, so it cannot be saved."}
            </div>
          )}
          {parsed.issues.map((l, n) => (
            <div key={n} className="queued-card__issue">
              Line {l.line + 1}: {l.reason}
            </div>
          ))}
          <Button type="primary" onClick={save} loading={saving} disabled={!selected || done || !assigned || !picked || !parsed.clean || !gameid || !groupid}>
            Save
          </Button>
        </div>

        <div className="table-section">
          {Object.entries(parsed.grouped).map(([length, numbers]) =>
            numbers.length === 0 ? null : (
              <div className="group" key={length}>
                <h3 className="group-header">
                  <span className="group-header__title">{mappingFor(Number(length), typ, types ?? [])?.typename.toUpperCase()}</span>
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
