import React, { useEffect, useRef, useState } from "react";
import { Button, Input, Modal, Popconfirm, message as toast } from "antd";
import { CopyOutlined, ReloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { termsOf } from "../QueueSearch";
import FindNav from "./FindNav";
import type { HistoryMessage } from "../utils/messageHistory";
import "../InsertHistory.css";

export type { HistoryMessage };

interface Props {
  open: boolean;
  messages: HistoryMessage[];
  onClose: () => void;
  // fetches the messages from the database again
  onRefresh: () => Promise<void>;
}

// edits are the reader's own, kept in this browser; History is never changed from here
const editKey = (id: number) => `history-edit:${id}`;
const storedEdit = (id: number) => {
  try {
    return localStorage.getItem(editKey(id));
  } catch {
    return null;
  }
};

const copy = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  } catch {
    toast.error("Could not copy. Select the text and copy it yourself.");
  }
};

// the text behind an editable box again, with the searched words marked
const marked = (text: string, terms: string[]) => {
  if (!terms.length) return text;
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.split(new RegExp(`(${escaped.join("|")})`, "gi")).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
};

// The saved messages of a game, group and day, Open and Close side by side. Each can be edited and
// copied; a search marks the matches and steps through them.
const HistoryModal: React.FC<Props> = ({ open, messages, onClose, onRefresh }) => {
  const [search, setSearch] = useState("");
  const [edits, setEdits] = useState<Record<number, string>>({});
  const [refreshing, setRefreshing] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);
  useEffect(() => {
    const kept: Record<number, string> = {};
    messages.forEach((m) => {
      const text = storedEdit(m.id);
      if (text !== null) kept[m.id] = text;
    });
    setEdits(kept);
  }, [messages]);

  const textOf = (m: HistoryMessage) => edits[m.id] ?? m.message.replace(/\r\n/g, "\n");
  const edit = (id: number, text: string) => {
    setEdits((e) => ({ ...e, [id]: text }));
    try {
      localStorage.setItem(editKey(id), text);
    } catch {
      // full or private: the edit lasts only while the page is open
    }
  };
  const refresh = async () => {
    setRefreshing(true);
    try {
      messages.forEach((m) => localStorage.removeItem(editKey(m.id)));
    } catch {
      // nothing was kept
    }
    setEdits({});
    await onRefresh();
    setRefreshing(false);
  };

  const columns = (["Open", "Close"] as const).map((typ) => ({ typ, rows: messages.filter((m) => (m.typ ?? "Open") === typ) }));
  // every typed or pasted line must be in the message; nothing is hidden
  const searched = termsOf(search);
  const matches = (text: string) => searched.length > 0 && searched.every((t) => text.toLowerCase().includes(t.toLowerCase()));
  const hits = columns.flatMap((c) => c.rows).filter((m) => matches(textOf(m)));
  const [cursor, setCursor] = useState(0);
  useEffect(() => setCursor(0), [search, messages]);
  const at = hits.length ? Math.min(cursor, hits.length - 1) : 0;
  const current = hits[at]?.id;
  const step = (by: 1 | -1) => hits.length && setCursor((at + by + hits.length) % hits.length);
  // bring the current match into view inside the list
  useEffect(() => {
    const box = list.current;
    const card = box?.querySelector<HTMLElement>(".history-message-card--current");
    const target = card?.querySelector("mark") ?? card;
    if (box && target) box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
  }, [current, search, messages]);

  const edited = Object.keys(edits).length;
  const refreshButton = (
    <Button icon={<ReloadOutlined />} loading={refreshing} onClick={edited ? undefined : refresh}>
      Refresh
    </Button>
  );

  return (
    <Modal title={<span className="modal-title">Insert History</span>} open={open} onCancel={onClose} footer={null} centered width={860}>
      <div className="history-head">
        <Input.TextArea
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onPressEnter={(e) => {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          }}
          placeholder="Search: number, amount or text (several lines work too)"
          autoSize={{ minRows: 1, maxRows: 5 }}
          aria-label="Search history"
        />
        {edited ? (
          <Popconfirm title="Drop your edits and load the saved messages again?" okText="Refresh" onConfirm={refresh}>
            {refreshButton}
          </Popconfirm>
        ) : (
          refreshButton
        )}
      </div>
      {searched.length > 0 && (
        <div className="history-search__count">
          <FindNav count={hits.length} index={at} onStep={step} />
          <span>
            in {messages.length} message{messages.length === 1 ? "" : "s"}
          </span>
        </div>
      )}
      <div ref={list} className="modal-body-content history-columns">
        {columns.map(({ typ, rows }) => (
          <section key={typ} className="history-column">
            <header className="history-column__head">
              <h4>
                {typ} <small>{rows.length}</small>
              </h4>
              <Button size="small" icon={<CopyOutlined />} disabled={!rows.length} onClick={() => copy(rows.map(textOf).join("\n"))}>
                Copy all
              </Button>
            </header>
            {rows.length === 0 && <p className="history-search__count">No {typ} messages.</p>}
            {rows.map((m) => {
              const text = textOf(m);
              const hit = matches(text);
              return (
                <article key={m.id} className={`history-message-card${hit ? " history-message-card--hit" : ""}${m.id === current ? " history-message-card--current" : ""}`}>
                  <div className="history-edit">
                    <div className="history-edit__marks" aria-hidden>
                      {marked(text, hit ? searched : [])}
                      {"\u200b"}
                    </div>
                    <textarea value={text} onChange={(e) => edit(m.id, e.target.value)} aria-label={`${typ} message saved at ${dayjs(m.created_at).format("hh:mm A")}`} spellCheck={false} />
                  </div>
                  <footer>
                    <span>
                      {dayjs(m.created_at).format("hh:mm A")}
                      {edits[m.id] !== undefined && " · edited"}
                    </span>
                    <Button size="small" icon={<CopyOutlined />} onClick={() => copy(text)}>
                      Copy
                    </Button>
                  </footer>
                </article>
              );
            })}
          </section>
        ))}
      </div>
    </Modal>
  );
};

export default HistoryModal;
