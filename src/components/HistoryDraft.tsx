import React, { useEffect, useState } from "react";
import { Button, Input, Popconfirm, Segmented } from "antd";
import { MESSAGE_END } from "../utils/betParser";
import type { Typ } from "../utils/queue";
import type { HistoryMessage } from "./HistoryModal";

// minutes of a day that starts at 1am
const fromOne = (h: number, m: number) => (h * 60 + m + 1380) % 1440;

// The saved messages of one half: saved before the game's open time is Open, after it Close.
const textOf = (messages: HistoryMessage[], typ: Typ, openTime?: string) => {
  const open = openTime ? fromOne(Number(openTime.split(":")[0]), Number(openTime.split(":")[1])) : null;
  return messages
    .filter((m) => {
      if (open === null) return true;
      const at = new Date(m.created_at);
      return (fromOne(at.getHours(), at.getMinutes()) < open ? "Open" : "Close") === typ;
    })
    .map((m) => m.message.replace(/\r\n/g, "\n").replace(/\n+$/, ""))
    .map((text) => (text.endsWith(MESSAGE_END) ? text : `${text}\n${MESSAGE_END}`))
    .join("\n");
};

export interface DraftSource {
  // identifies the user, day, game and group the draft belongs to
  draftKey: string;
  openTime?: string;
  typ: Typ;
  onUse: (text: string, typ: Typ) => void;
}

// A private, editable copy of the saved messages. Nothing here touches History; the draft is kept
// in this browser. Like the messages themselves it cannot be copied out.
const HistoryDraft: React.FC<DraftSource & { messages: HistoryMessage[] }> = ({ messages, draftKey, openTime, typ, onUse }) => {
  const [half, setHalf] = useState<Typ>(typ);
  const key = `history-draft:${draftKey}|${openTime ? half : "all"}`;
  const [draft, setDraft] = useState<{ key: string; text: string }>({ key: "", text: "" });

  useEffect(() => {
    let text: string | null = null;
    try {
      text = localStorage.getItem(key);
    } catch {
      // private window: the draft is not kept
    }
    setDraft({ key, text: text ?? textOf(messages, half, openTime) });
  }, [key, messages, half, openTime]);

  const change = (text: string) => {
    setDraft({ key, text });
    try {
      localStorage.setItem(key, text);
    } catch {
      // full storage: the draft just is not kept
    }
  };
  const restart = () => {
    try {
      localStorage.removeItem(key);
    } catch {
      // nothing was kept
    }
    setDraft({ key, text: textOf(messages, half, openTime) });
  };
  const block = (e: React.SyntheticEvent) => e.preventDefault();

  return (
    <div className="history-draft">
      {openTime && (
        <Segmented<Typ>
          className="sheet-kind"
          value={half}
          onChange={setHalf}
          options={[
            { value: "Open", label: `Open (saved before ${openTime})` },
            { value: "Close", label: "Close (after)" },
          ]}
        />
      )}
      <Input.TextArea
        value={draft.text}
        onChange={(e) => change(e.target.value)}
        onCopy={block}
        onCut={block}
        onDragStart={block}
        autoSize={{ minRows: 12, maxRows: 18 }}
        aria-label="Draft"
        className="history-draft__text"
      />
      <p className="history-search__count">
        Saved here as you type; History does not change. To replace what is saved: delete the old entries on the History page, then put the
        draft in the box and Update.
      </p>
      <div className="history-draft__actions">
        <Popconfirm title="Drop your edits and copy the saved messages again?" onConfirm={restart} okText="Start again">
          <Button>Start again from messages</Button>
        </Popconfirm>
        <Popconfirm
          title={`Put this ${openTime ? half + " " : ""}draft in the box?`}
          description="Update adds its bets on top of History. Delete the old entries first, or they are counted twice."
          onConfirm={() => onUse(draft.text, half)}
          okText="Put in box"
          disabled={!draft.text.trim()}
        >
          <Button type="primary" disabled={!draft.text.trim()}>
            Put in Insert box
          </Button>
        </Popconfirm>
      </div>
    </div>
  );
};

export default HistoryDraft;
