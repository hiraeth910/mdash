import React, { useEffect, useState } from "react";
import { Card, Input, Modal } from "antd";
import dayjs from "dayjs";
import { mark, termsOf } from "../QueueSearch";
import "../InsertHistory.css";

export interface HistoryMessage {
  id: number;
  created_at: string;
  message: string;
}

// The saved messages of a game, group and day, with a search over them. View only: they can be
// read but not selected or copied.
const HistoryModal: React.FC<{ open: boolean; messages: HistoryMessage[]; onClose: () => void }> = ({ open, messages, onClose }) => {
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);
  // every typed or pasted line must be in the message
  const searched = termsOf(search);
  const found = messages.filter((m) => searched.every((t) => m.message.toLowerCase().includes(t.toLowerCase())));
  const block = (e: React.SyntheticEvent) => e.preventDefault();

  return (
    <Modal title={<span className="modal-title">Insert History</span>} open={open} onCancel={onClose} footer={null} centered width={600}>
      <Input.TextArea
        allowClear
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search: number, amount or text (several lines work too)"
        autoSize={{ minRows: 1, maxRows: 5 }}
        aria-label="Search history"
        className="history-search"
      />
      {searched.length > 0 && (
        <div className="history-search__count">
          {found.length} of {messages.length} message{messages.length === 1 ? "" : "s"}
        </div>
      )}
      <div className="modal-body-content h-96 overflow-y-auto flex flex-col gap-2 p-2" onCopy={block} onCut={block} onContextMenu={block}>
        {found.map((msg) => (
          <Card key={msg.id} className="history-message-card">
            <Card.Meta
              title={
                <div className="history-message-text">
                  {msg.message.replace(/\r\n/g, "\n").split("\n").map((line, index) => (
                    <div key={index}>{searched.length > 0 ? mark(line, searched) : line}</div>
                  ))}
                </div>
              }
              description={dayjs(msg.created_at).format("hh:mm A")}
            />
          </Card>
        ))}
      </div>
    </Modal>
  );
};

export default HistoryModal;
