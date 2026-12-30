import React, { useEffect, useRef, useState } from "react";
import { Button, Card, Input, Modal } from "antd";
import HistoryDraft, { type DraftSource } from "./HistoryDraft";
import dayjs from "dayjs";
import { mark, termsOf } from "../QueueSearch";
import FindNav from "./FindNav";
import "../InsertHistory.css";

export interface HistoryMessage {
  id: number;
  created_at: string;
  message: string;
}

// The saved messages of a game, group and day, with a search over them. View only: they can be
// read but not selected or copied.
interface Props {
  open: boolean;
  messages: HistoryMessage[];
  onClose: () => void;
  // set to let the reader work on a private draft of the messages
  draft?: DraftSource;
}

const HistoryModal: React.FC<Props> = ({ open, messages, onClose, draft }) => {
  const [search, setSearch] = useState("");
  const [drafting, setDrafting] = useState(false);
  useEffect(() => {
    if (!open) {
      setSearch("");
      setDrafting(false);
    }
  }, [open]);
  // every typed or pasted line must be in the message
  const searched = termsOf(search);
  // nothing is hidden: the matching messages are only marked and counted
  const matches = (text: string) => searched.length > 0 && searched.every((t) => text.toLowerCase().includes(t.toLowerCase()));
  const list = useRef<HTMLDivElement>(null);
  const hits = messages.filter((m) => matches(m.message));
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
  const block = (e: React.SyntheticEvent) => e.preventDefault();

  return (
    <Modal title={<span className="modal-title">Insert History</span>} open={open} onCancel={onClose} footer={null} centered width={600}>
      {draft && (
        <Button className="history-draft__switch" onClick={() => setDrafting((d) => !d)}>
          {drafting ? "Back to messages" : "Edit as draft"}
        </Button>
      )}
      {draft && drafting ? (
        <HistoryDraft {...draft} messages={messages} />
      ) : (
        <>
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
            className="history-search"
          />
          {searched.length > 0 && (
            <div className="history-search__count">
              <FindNav count={hits.length} index={at} onStep={step} />
              <span>
                in {messages.length} message{messages.length === 1 ? "" : "s"}
              </span>
            </div>
          )}
          <div ref={list} className="modal-body-content h-96 overflow-y-auto flex flex-col gap-2 p-2" onCopy={block} onCut={block} onContextMenu={block}>
            {messages.map((msg) => (
              <Card key={msg.id} className={`history-message-card${matches(msg.message) ? " history-message-card--hit" : ""}${msg.id === current ? " history-message-card--current" : ""}`}>
                <Card.Meta
                  title={
                    <div className="history-message-text">
                      {msg.message.replace(/\r\n/g, "\n").split("\n").map((line, index) => (
                        <div key={index}>{matches(msg.message) ? mark(line, searched) : line}</div>
                      ))}
                    </div>
                  }
                  description={dayjs(msg.created_at).format("hh:mm A")}
                />
              </Card>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
};

export default HistoryModal;
