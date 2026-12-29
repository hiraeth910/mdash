import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button, DatePicker, Input, Popconfirm, Select, Spin, Tabs, Tag, message } from "antd";
import dayjs, { type Dayjs } from "dayjs";
import { addQueued, prepare, read, useBetTypes, useQueuedDay, type Typ } from "./utils/queue";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import "./QueuedMessages.css";
import QueuedGroups, { useAssignments } from "./QueuedGroups";

interface Edit {
  text?: string;
  typ?: Typ;
  error?: string;
}

const BATCH = 10;

const QueuedMessages: React.FC = () => {
  useDocumentTitle("Queued messages");
  const [date, setDate] = useState<Dayjs>(dayjs());
  const [defaultTyp, setDefaultTyp] = useState<Typ>("Open");
  const types = useBetTypes();
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [sending, setSending] = useState(false);
  const assignments = useAssignments();
  const [tab, setTab] = useState("messages");
  const sentinel = useRef<HTMLDivElement>(null);
  const dateStr = date.format("YYYY-MM-DD");
  const { items, hasMore, loading, load, merge } = useQueuedDay(dateStr);
  useEffect(() => setEdits({}), [dateStr]);

  const oldest = items[items.length - 1]?.id;
  useEffect(() => {
    const node = sentinel.current;
    if (!node || !hasMore || !oldest) return;
    let busy = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || busy) return;
      busy = true;
      load({ before: oldest }).catch(() => message.error("Failed to load more"));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [load, hasMore, oldest, tab]);

  const rows = useMemo(
    () =>
      items.map((item) => {
        const edit = edits[item.id] ?? {};
        const text = edit.text ?? item.edited_message ?? prepare(item.message);
        const typ = edit.typ ?? assignments.typOf(item.source_group) ?? defaultTyp;
        const target = assignments.target(item.source_group);
        return { item, text, typ, target, error: edit.error, ...read(text, typ, types ?? []) };
      }),
    [items, edits, defaultTyp, types, assignments.target, assignments.typOf]
  );
  const ready = rows.filter((r) => r.item.status === "pending" && r.clean && r.target);

  const change = (id: number, patch: Edit) => setEdits((e) => ({ ...e, [id]: { ...e[id], error: undefined, ...patch } }));

  const send = async (list: typeof rows) => {
    setSending(true);
    let added = 0;
    let failed = 0;
    try {
      for (let i = 0; i < list.length; i += BATCH) {
        const batch = list.slice(i, i + BATCH);
        const results = await addQueued(
          batch.map((r) => ({
            id: r.item.id,
            message: r.text,
            data: r.entries.map((e) => ({ number: e.number, typeid: e.typeid, type: e.type, amount: e.amount })),
          }))
        );
        results.forEach((result) => {
          const row = batch.find((r) => r.item.id === result.id);
          if (!row) return;
          if (result.ok) {
            added++;
            merge([{ ...row.item, status: "inserted", edited_message: row.text, inserted_message_id: result.messageId ?? null }]);
            setEdits((e) => ({ ...e, [result.id]: { typ: row.typ } }));
          } else {
            failed++;
            setEdits((e) => ({ ...e, [result.id]: { ...e[result.id], error: result.error } }));
          }
        });
      }
    } catch {
      message.error("Sending failed. Reload to see which messages were added.");
    } finally {
      setSending(false);
      if (added) message.success(`${added} message${added > 1 ? "s" : ""} added`);
      if (failed) message.error(`${failed} message${failed > 1 ? "s" : ""} not added`);
    }
  };

  return (
    <div className="queued-page">
      <Tabs activeKey={tab} onChange={setTab} items={[{ key: "messages", label: "Messages" }, { key: "groups", label: "Group assignments" }]} />
      <div className="queued-toolbar">
        <h2>Queued messages</h2>
        {tab === "messages" && (
          <>
        <DatePicker value={date} format="DD-MM-YYYY" allowClear={false} onChange={(d) => d && setDate(d)} disabledDate={(d) => d.isAfter(dayjs(), "day")} />
        <Select<Typ> value={defaultTyp} onChange={setDefaultTyp} options={[{ value: "Open", label: "Open" }, { value: "Close", label: "Close" }]} style={{ width: 100 }} />
        <Popconfirm
          title={`Add ${ready.length} clean message${ready.length === 1 ? "" : "s"}?`}
          description="Messages with errors are left out."
          onConfirm={() => send(ready)}
          disabled={ready.length === 0 || sending}
        >
          <Button type="primary" loading={sending} disabled={ready.length === 0}>
            Add all clean ({ready.length})
          </Button>
        </Popconfirm>
          </>
        )}
      </div>

      {tab === "groups" ? (
        <QueuedGroups assignments={assignments} />
      ) : loading || !types ? (
        <Spin />
      ) : rows.length === 0 ? (
        <p className="queued-empty">No messages for this day yet.</p>
      ) : (
        rows.map((row) => {
          const { item, text, typ, target, entries, issues, clean, error } = row;
          const done = item.status !== "pending";
          return (
            <div key={item.id} className={`queued-card ${done ? "queued-card--done" : clean ? "" : "queued-card--error"}`}>
              <div className="queued-card__head">
                <span>
                  {dayjs(item.received_at).format("hh:mm:ss A")}
                  {item.source_group && ` · ${item.source_group}`}
                  {item.sender && ` · ${item.sender}`}
                  {target ? <strong> → {target}</strong> : !done && item.source_group && <Button type="link" size="small" onClick={() => setTab("groups")}>Assign group</Button>}
                </span>
                {item.status === "inserted" ? (
                  <Tag color="green">Added · #{item.inserted_message_id}</Tag>
                ) : item.status === "processing" ? (
                  <Tag color="orange">Check manually</Tag>
                ) : clean ? (
                  <Tag color="blue">Ready</Tag>
                ) : (
                  <Tag color="red">{entries.length === 0 && issues.length === 0 ? "No entries" : "Needs fixing"}</Tag>
                )}
              </div>
              <div className="queued-card__body">
                <pre className="queued-card__original">{item.message}</pre>
                <div>
                  <Input.TextArea value={text} disabled={done} autoSize={{ minRows: 3, maxRows: 12 }} onChange={(e) => change(item.id, { text: e.target.value })} aria-label="Processed text" />
                  <div className="queued-card__entries">
                    {entries.map((e, i) => (
                      <Tag key={i}>
                        {e.type} {e.number} — {e.amount}
                      </Tag>
                    ))}
                  </div>
                  {!done &&
                    issues.map((l, i) => (
                      <div key={i} className="queued-card__issue">
                        Line {l.line + 1} “{l.raw.trim()}”: {l.reason}
                      </div>
                    ))}
                  {!done && item.auto_note && <div className="queued-card__issue">Not added automatically: {item.auto_note}</div>}
                  {error && <div className="queued-card__issue">{error}</div>}
                  <div className="queued-card__foot">
                    <strong>Total {entries.reduce((s, e) => s + e.amount, 0)}</strong>
                    {!done && (
                      <>
                        <Select<Typ> size="small" value={typ} onChange={(v) => change(item.id, { typ: v })} options={[{ value: "Open", label: "Open" }, { value: "Close", label: "Close" }]} style={{ width: 90 }} />
                        <Button size="small" disabled={!clean || !target || sending} onClick={() => send([row])}>
                          Add
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })
      )}
      <div ref={sentinel} />
    </div>
  );
};

export default QueuedMessages;
