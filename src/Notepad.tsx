import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, DatePicker, Input, Modal, Popconfirm, Spin, message } from "antd";
import type { InputRef } from "antd";
import {
  CalendarOutlined,
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  LeftOutlined,
  RightOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import dayjs, { type Dayjs } from "dayjs";
import { apiClient } from "./utils/api";

type Note = { id: number; content: string; created_at: string };
type View = "list" | "edit";
type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

// A personal, day-wise notepad -- shown to every logged-in role. Notes belong to whoever wrote
// them (see controllers/notes.js on the backend); nothing here is shared across accounts.
//
// Styled after the iOS Notes app: a list of notes (bold first line as the title, a one-line
// preview and the time underneath), a full-screen editor, and a search field. Nothing is sent while
// you type: the note is saved once, when you leave it (back / Done) or close the Notepad. The day is picked from a strip of seven days that the arrows step back and forth
// through, plus a date picker for jumping further.
//
// Editing uses PUT /notes/:id. If the server has no such route (404/405) it falls back to saving
// the text as a new note for the same day and deleting the old one -- same content and day, but
// the note's time becomes the time of the edit.

let putUnsupported = false;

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
  const [windowEnd, setWindowEnd] = useState<Dayjs>(dayjs()); // last day shown in the strip
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [stamp, setStamp] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const editorRef = useRef<InputRef | null>(null);

  // The editor's live state lives in refs too, so the (queued) save always sees the latest text
  // and the note id that an earlier save in the queue may only just have created.
  const textRef = useRef("");
  const idRef = useRef<number | null>(null);
  const savedRef = useRef("");
  const dateRef = useRef("");
  const queueRef = useRef<Promise<boolean>>(Promise.resolve(true));

  const dateStr = selectedDate.format("YYYY-MM-DD");
  dateRef.current = dateStr;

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

  // Seven consecutive days ending at windowEnd, oldest first.
  const strip = useMemo(() => Array.from({ length: 7 }, (_, i) => windowEnd.subtract(6 - i, "day")), [windowEnd]);

  const visibleNotes = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? notes.filter((n) => n.content.toLowerCase().includes(q)) : notes;
  }, [notes, query]);

  // Changes the selected day and scrolls the strip just enough to keep it in view. `edge` says
  // which side it should land on when it was off-screen.
  const goToDate = (d: Dayjs, edge: "left" | "right" | "middle") => {
    const today = dayjs();
    const day = d.isAfter(today, "day") ? today : d;
    setSelectedDate(day);
    setQuery("");
    const start = windowEnd.subtract(6, "day");
    if (day.isBefore(start, "day") || day.isAfter(windowEnd, "day")) {
      const end = edge === "left" ? day.add(6, "day") : edge === "middle" ? day.add(3, "day") : day;
      setWindowEnd(end.isAfter(today, "day") ? today : end);
    }
  };

  const isToday = selectedDate.isSame(dayjs(), "day");

  // ---- saving ---------------------------------------------------------------------------------

  const writeNote = async (content: string): Promise<void> => {
    const id = idRef.current;
    if (id === null) {
      const res = await apiClient.post<{ note: Note }>("/notes", { date: dateRef.current, content });
      idRef.current = res.data.note.id;
      setNotes((prev) => [res.data.note, ...prev]);
      return;
    }
    if (!putUnsupported) {
      try {
        const res = await apiClient.put<{ note?: Note }>(`/notes/${id}`, { content });
        const updated = res.data?.note;
        setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...(updated || {}), content } : n)));
        return;
      } catch (err) {
        const status = (err as { response?: { status?: number } }).response?.status;
        if (status !== 404 && status !== 405) throw err;
        putUnsupported = true;
      }
    }
    // No edit route on the server: store the new text as a fresh note for the day, then drop the old.
    const res = await apiClient.post<{ note: Note }>("/notes", { date: dateRef.current, content });
    idRef.current = res.data.note.id;
    setNotes((prev) => [res.data.note, ...prev.filter((n) => n.id !== id)]);
    try {
      await apiClient.delete(`/notes/${id}`);
    } catch {
      /* the old copy stays until the next reload; the new text is already safe */
    }
  };

  // One save at a time, in order; each reads the latest text when its turn comes.
  const persist = useCallback((): Promise<boolean> => {
    const task = queueRef.current.then(async () => {
      const content = textRef.current.trim();
      if (!content || content === savedRef.current.trim()) {
        return true;
      }
      setSaveState("saving");
      try {
        await writeNote(content);
        savedRef.current = content;
        setSaveState("saved");
        return true;
      } catch {
        setSaveState("error");
        message.error("Couldn't save the note");
        return false;
      }
    });
    queueRef.current = task;
    return task;
  }, []);

  const onType = (value: string) => {
    setText(value);
    textRef.current = value;
    setSaveState(value.trim() === savedRef.current.trim() ? "idle" : "dirty");
  };

  // Saves whatever is pending right now. An emptied existing note is deleted, like iOS does.
  // Resolves false if the save failed, so the caller can keep the editor open.
  const flush = async (): Promise<boolean> => {
    if (!(await persist())) return false;
    const id = idRef.current;
    if (id !== null && textRef.current.trim() === "") {
      idRef.current = null;
      setNotes((prev) => prev.filter((n) => n.id !== id));
      try {
        await apiClient.delete(`/notes/${id}`);
      } catch {
        message.error("Failed to delete the empty note");
      }
    }
    return true;
  };

  const closeEditor = async () => {
    if (await flush()) setView("list");
  };

  const closeModal = () => {
    void flush().then((ok) => {
      if (!ok) message.warning("The last edit couldn't be saved");
    });
    setOpen(false);
  };

  const beginEdit = (n: Note | null) => {
    const content = n?.content ?? "";
    idRef.current = n?.id ?? null;
    textRef.current = content;
    savedRef.current = content;
    setText(content);
    setStamp(n ? dayjs(n.created_at).format("D MMMM YYYY [at] hh:mm A") : "");
    setSaveState("idle");
    queueRef.current = Promise.resolve(true);
    setView("edit");
    setTimeout(() => editorRef.current?.focus(), 50);
  };

  const removeNote = async () => {
    const id = idRef.current;
    await queueRef.current;
    const id2 = idRef.current ?? id;
    textRef.current = "";
    savedRef.current = "";
    idRef.current = null;
    setView("list");
    if (id2 === null) return;
    const previous = notes;
    setNotes((prev) => prev.filter((n) => n.id !== id2));
    try {
      await apiClient.delete(`/notes/${id2}`);
    } catch {
      setNotes(previous);
      message.error("Failed to delete note");
    }
  };

  const openModal = () => {
    const today = dayjs();
    setSelectedDate(today);
    setWindowEnd(today);
    setNotes([]);
    setQuery("");
    idRef.current = null;
    textRef.current = "";
    savedRef.current = "";
    setText("");
    setView("list");
    setOpen(true);
  };

  const statusText = saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Not saved" : "";

  return (
    <>
      <Button className="admin-bar__btn admin-bar__btn--notepad" icon={<FileTextOutlined />} onClick={openModal}>
        Notepad
      </Button>
      <Modal
        open={open}
        onCancel={closeModal}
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
                <Button
                  type="text"
                  className="notepad__arrow"
                  icon={<LeftOutlined />}
                  onClick={() => goToDate(selectedDate.subtract(1, "day"), "left")}
                  aria-label="Previous day"
                />
                {strip.map((d) => {
                  const active = d.isSame(selectedDate, "day");
                  return (
                    <button
                      key={d.format("YYYY-MM-DD")}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`notepad__day${active ? " is-active" : ""}`}
                      onClick={() => goToDate(d, "middle")}
                    >
                      <span className="notepad__day-name">{d.format("ddd")}</span>
                      <span className="notepad__day-num">{d.format("D")}</span>
                    </button>
                  );
                })}
                <Button
                  type="text"
                  className="notepad__arrow"
                  icon={<RightOutlined />}
                  disabled={isToday}
                  onClick={() => goToDate(selectedDate.add(1, "day"), "right")}
                  aria-label="Next day"
                />
                <DatePicker
                  value={selectedDate}
                  allowClear={false}
                  disabledDate={(d) => d.isAfter(dayjs(), "day")}
                  onChange={(d) => d && goToDate(d, "middle")}
                  suffixIcon={<CalendarOutlined />}
                  placeholder=""
                  inputReadOnly
                  className="notepad__picker"
                  aria-label="Pick a date"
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
                        <button key={n.id} type="button" className="notepad__row" onClick={() => beginEdit(n)}>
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
                  onClick={() => beginEdit(null)}
                  aria-label="New note"
                />
              </div>
            </>
          )}

          {view === "edit" && (
            <>
              <div className="notepad__nav">
                <Button type="text" className="notepad__back" icon={<LeftOutlined />} onClick={() => void closeEditor()}>
                  Notes
                </Button>
                <span className={`notepad__status is-${saveState}`} aria-live="polite">
                  {statusText}
                </span>
                <span className="notepad__nav-actions">
                  <Popconfirm
                    title="Delete this note?"
                    onConfirm={() => void removeNote()}
                    okText="Delete"
                    okButtonProps={{ danger: true }}
                    getPopupContainer={() => document.body}
                  >
                    <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete note" />
                  </Popconfirm>
                  <Button type="text" className="notepad__done" onClick={() => void closeEditor()}>
                    Done
                  </Button>
                </span>
              </div>
              <div className="notepad__stamp">{stamp || dayLabel(selectedDate)}</div>
              <Input.TextArea
                ref={editorRef}
                value={text}
                onChange={(e) => onType(e.target.value)}
                placeholder="Start typing…"
                variant="borderless"
                className="notepad__editor"
                autoSize={{ minRows: 10, maxRows: 18 }}
                aria-label="Note text"
              />
            </>
          )}
        </div>
      </Modal>
    </>
  );
};

export default Notepad;
