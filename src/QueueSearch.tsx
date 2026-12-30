import React, { useEffect, useState } from "react";
import { Button, Input, Modal, Spin, message } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { apiClient } from "./utils/api";

export interface Found {
  id: number;
  at: string;
  sender: string | null;
  text: string;
  saved: boolean;
}

interface Props {
  date: string;
  source: string | null;
  // where a message belongs, e.g. "Sri Devi · Open · Images"
  place: (found: Found) => string;
  // shows the box a waiting message is in
  onOpen: (found: Found, terms: string[]) => void;
}

// each line typed or pasted is something the message must hold
export const termsOf = (q: string) => q.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);

// the lines holding the search text, or the first few when only the sender matched
const lines = (text: string, terms: string[]) => {
  const all = text.split(/\r?\n/);
  const hits = all.filter((l) => terms.some((t) => l.toLowerCase().includes(t.toLowerCase())));
  return (hits.length ? hits : all).slice(0, Math.max(6, terms.length));
};

export const mark = (line: string, terms: string[]) => {
  const term = terms.find((t) => line.toLowerCase().includes(t.toLowerCase()));
  if (!term) return line;
  const at = line.toLowerCase().indexOf(term.toLowerCase());
  return (
    <>
      {line.slice(0, at)}
      <mark>{line.slice(at, at + term.length)}</mark>
      {line.slice(at + term.length)}
    </>
  );
};

// Searches every message held for the chosen group and day, including ones already updated.
const QueueSearch: React.FC<Props> = ({ date, source, place, onOpen }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; results: Found[] }>({ q: "", results: [] });
  const [busy, setBusy] = useState(false);
  const q = text.trim();

  useEffect(() => {
    if (!open || !source || !q) return;
    let stale = false;
    // wait for a pause in the typing
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const { data } = await apiClient.get<{ results: Found[] }>("/queue-search", { params: { date, group: source, q } });
        if (!stale) setFound({ q, results: data.results });
      } catch {
        if (!stale) message.error("Search failed");
      }
      if (!stale) setBusy(false);
    }, 350);
    return () => {
      stale = true;
      window.clearTimeout(timer);
      setBusy(false);
    };
  }, [open, source, date, q]);

  const current = found.q === q ? found.results : [];

  return (
    <>
      <Button icon={<SearchOutlined />} onClick={() => setOpen(true)} disabled={!source}>
        Search
      </Button>
      <Modal title={<span style={{ color: "var(--color-heading)" }}>Search messages</span>} open={open} onCancel={() => setOpen(false)} footer={null} destroyOnClose>
        <div className="queued-transfer">
          <Input.TextArea autoFocus allowClear value={text} onChange={(e) => setText(e.target.value)} placeholder="Number, amount, sender, or paste several lines" autoSize={{ minRows: 2, maxRows: 8 }} aria-label="Search messages" />
          {busy && <Spin />}
          {!busy && q && found.q === q && current.length === 0 && <div className="queued-times">Nothing found in {source} on {dayjs(date).format("DD-MM-YYYY")}.</div>}
          {current.length > 0 && <div className="queued-times">{current.length} message{current.length > 1 ? "s" : ""}, newest first</div>}
          {current.map((r) => (
            <button
              key={r.id}
              type="button"
              className="queue-viewer__item"
              disabled={r.saved}
              onClick={() => {
                onOpen(r, termsOf(q));
                setOpen(false);
              }}
            >
              <span className="queue-viewer__head">
                {dayjs(r.at).format("hh:mm A")} · {r.sender || "unknown"} · {place(r)} · {r.saved ? "Updated" : "Waiting"}
              </span>
              <span className="queued-search__text">
                {lines(r.text, termsOf(q)).map((l, n) => (
                  <span key={n}>{mark(l, termsOf(q))}</span>
                ))}
              </span>
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
};

export default QueueSearch;
