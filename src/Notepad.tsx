import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button, DatePicker, Input, Modal, Popconfirm, Spin, message } from "antd";
import type { InputRef } from "antd";
import {
  CalendarOutlined,
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  LeftOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { apiClient } from "./utils/api";

type Note = { id: number; content: string; created_at: string };
type View = "list" | "read" | "compose";

// A personal, day-wise notepad -- shown to every logged-in role. Notes belong to whoever wrote
// them (see controllers/notes.js on the backend); nothing here is shared across accounts.
//
// Styled after the iOS Notes app: a list of notes (bold first line as the title, a one-line
// preview and the time underneath), a full-screen editor with "back = saved" behaviour, and a
// search field. The API only lists a single day at a time and has no edit endpoint, so the day
// is picked from a strip of the last week (plus a date picker for anything older) and a saved
// note can be read or deleted but not edited.

const splitNote = (content: string) => {
  const lines = content.split(/\r?\n/);
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first === -1) return { title: "New note", preview: "" };
  const title = lines[first].trim();
  const preview = lines
    .slice(first + 1)
    .filter((l) => l.trim() !== "")
    .join(" ")
    .trim();
  return { title, preview };
};

const dayLabel = (d: Dayjs) => {
  const today = dayjs();
  if (d.isSame(today, "day")) return "Today";
  if (d.isSame(today.subtract(1, "day"), "day")) return "Yesterday";
  return d.format("dddd, DD MMM YYYY");
};

const Notepad: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("list");
  const [selectedDate, setSelectedDate] = useState<Dayjs>(dayjs());
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  const draftRef = useRef<InputRef | null>(null);

  const dateStr = selectedDate.format("YYYY-MM-DD");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await apiClient.get<{ notes: Note[] }>("/notes", { params: { date: dateStr } });
        if (!cancelled) setNotes(res.data.notes || []);
      } catch {
        if (!cancelled) message.error("Failed to load notes");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, dateStr]);

  // The last seven days, oldest first (iOS-style strip); anything older goes through the picker.
  const strip = useMemo(() => Array.from({ length: 7 }, (_, i) => dayjs().subtract(6 - i, "day")), []);

  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? notes.filter((n) => n.content.toLowerCase().includes(q)) : notes;
  }, [notes, query]);

  const activeNote = notes.find((n) => n.id === activeId) || null;

  const openModal = () => {
    setSelectedDate(dayjs());
    setNotes([]);
    setQuery("");
    setDraft("");
    setActiveId(null);
    setView("list");
    setOpen(true);
  };

  // Saves a non-empty draft and returns to the list -- like iOS, leaving the editor keeps what
  // you typed. Resolves false (staying in the editor) only if the save itself failed.
  const saveDraft = async (): Promise<boolean> => {
    const content = draft.trim();
    if (!content) {
      setDraft("");
      setView("list");
      return true;
    }
    setSaving(true);
    try {
      const res = await apiClient.post<{ note: Note }>("/notes", { date: dateStr, content });
      setNotes((prev) => [res.data.note, ...prev]);
      setDraft("");
      setView("list");
      return true;
    } catch {
      message.error("Failed to save note");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const removeNote = async (id: number) => {
    const previous = notes;
    setNotes((prev) => prev.filter((n) => n.id !== id));
    setActiveId(null);
    setView("list");
    try {
      await apiClient.delete(`/notes/${id}`);
    } catch {
      setNotes(previous);
      message.error("Failed to delete note");
    }
  };

  const startCompose = () => {
    setDraft("");
    setView("compose");
    // Focus once the editor has mounted so the keyboard is up straight away on phones.
    setTimeout(() => draftRef.current?.focus(), 50);
  };

  const readNote = (id: number) => {
    setActiveId(id);
    setView("read");
  };

  const pickDate = (d: Dayjs) => {
    setSelectedDate(d);
    setQuery("");
  };

  const isStripDay = strip.some((d) => d.isSame(selectedDate, "day"));

  return (
    <>
      <Button className="admin-bar__btn admin-bar__btn--notepad" icon={<FileTextOutlined />} onClick={openModal}>
        Notepad
      </Button>
      <Modal
        open={open}
        onCancel={() => setOpen(false)}
        footer={null}
        title={null}
        closable={view === "list"}
        width={460}
        centered
        destroyOnClose
        className="notepad-modal"
      >
        <div className="notepad">
          {view === "list" && (
            <>
              <h2 className="notepad__title">Notes</h2>
              <Input
                allowClear
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                prefix={<SearchOutlined />}
                placeholder="Search"
                className="notepad__search"
                aria-label="Search notes"
              />
              <div className="notepad__strip" role="tablist" aria-label="Pick a day">
                {strip.map((d) => {
                  const active = d.isSame(selectedDate, "day");
                  return (
                    <button
                      key={d.format("YYYY-MM-DD")}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`notepad__day${active ? " is-active" : ""}`}
                      onClick={() => pickDate(d)}
                    >
                      <span className="notepad__day-name">{d.format("ddd")}</span>
                      <span className="notepad__day-num">{d.format("D")}</span>
                    </button>
                  );
                })}
                <DatePicker
                  value={selectedDate}
                  allowClear={false}
                  disabledDate={(d) => d.isAfter(dayjs(), "day")}
                  onChange={(d) => d && pickDate(d)}
                  suffixIcon={<CalendarOutlined />}
                  placeholder=""
                  inputReadOnly
                  className={`notepad__picker${isStripDay ? "" : " is-active"}`}
                  aria-label="Pick an older date"
                />
              </div>
              <div className="notepad__section">{dayLabel(selectedDate)}</div>
              <div className="notepad__body">
                {loading ? (
                  <div className="notepad__loading">
                    <Spin size="small" />
                  </div>
                ) : visibleNotes.length === 0 ? (
                  <p className="notepad__empty">{query.trim() ? "No Results" : "No notes for this day."}</p>
                ) : (
                  <div className="notepad__list">
                    {visibleNotes.map((n) => {
                      const { title, preview } = splitNote(n.content);
                      return (
                        <button key={n.id} type="button" className="notepad__row" onClick={() => readNote(n.id)}>
                          <span className="notepad__row-title">{title}</span>
                          <span className="notepad__row-sub">
                            <span className="notepad__row-time">{dayjs(n.created_at).format("hh:mm A")}</span>
                            <span className="notepad__row-preview">{preview || "No additional text"}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <div className="notepad__footer">
                <span className="notepad__count">
                  {notes.length} {notes.length === 1 ? "Note" : "Notes"}
                </span>
                <Button
                  type="text"
                  className="notepad__compose"
                  icon={<EditOutlined />}
                  onClick={startCompose}
                  aria-label="New note"
                />
              </div>
            </>
          )}

          {view === "read" && activeNote && (
            <>
              <div className="notepad__nav">
                <Button type="text" className="notepad__back" icon={<LeftOutlined />} onClick={() => setView("list")}>
                  Notes
                </Button>
                <Popconfirm
                  title="Delete this note?"
                  onConfirm={() => removeNote(activeNote.id)}
                  okText="Delete"
                  okButtonProps={{ danger: true }}
                  getPopupContainer={() => document.body}
                >
                  <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete note" />
                </Popconfirm>
              </div>
              <div className="notepad__stamp">
                {dayjs(activeNote.created_at).format("D MMMM YYYY [at] hh:mm A")}
              </div>
              <div className="notepad__read">{activeNote.content}</div>
            </>
          )}

          {view === "compose" && (
            <>
              <div className="notepad__nav">
                <Button type="text" className="notepad__back" icon={<LeftOutlined />} onClick={saveDraft} disabled={saving}>
                  Notes
                </Button>
                <Button type="text" className="notepad__done" loading={saving} onClick={saveDraft}>
                  Done
                </Button>
              </div>
              <div className="notepad__stamp">{dayLabel(selectedDate)}</div>
              <Input.TextArea
                ref={draftRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Start typing…"
                variant="borderless"
                className="notepad__editor"
                autoSize={{ minRows: 10, maxRows: 18 }}
                aria-label="Note text"
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                    e.preventDefault();
                    void saveDraft();
                  }
                }}
              />
            </>
          )}
        </div>
      </Modal>
    </>
  );
};

export default Notepad;
