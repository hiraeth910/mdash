import React, { useState, useEffect, useRef } from "react";
import { everyWhileVisible } from "./utils/whileVisible";
import { urlParam, useUrlChoice, useUrlDate, useUrlSync } from "./utils/urlState";
import { Input, Button, message, Spin, Select, DatePicker } from "antd";
import { PictureOutlined } from "@ant-design/icons";
import { apiClient } from "./utils/api";
import { getGames } from "./utils/gamesCache";
import dayjs from "dayjs";
import { Link, useNavigate, useParams } from "react-router-dom";
import "./InsertHistory.css";
import { useUserStore } from "./store/store";
import CalculatorButton from "./Calculator";
import moment from "moment";
import { IGame } from "./games";
import { IGroup } from "./userGames";
import { checkAuthAndHandleLogout } from "./authcheck";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import {  fillWithNextValue } from "./utils/helpter";
import { HEADER_RE, mappingFor, parseBets, type NumberEntry } from "./utils/betParser";
import { compressForUpload } from "./utils/imageCompress";
import { ocrBetPairs } from "./utils/ocr";
import { searchProps } from "./utils/selectSearch";
import PanaButtons from "./components/PanaButtons";
import HistoryModal from "./components/HistoryModal";
import { fetchMessageHistory, type HistoryMessage } from "./utils/messageHistory";
import InsertHistoryEditor, { LineIssueKind } from "./InsertHistoryEditor";
import { useHolidays } from "./utils/useHolidays";
import { useQueueAccess } from "./utils/useQueueAccess";
import type { EditorView } from "@codemirror/view";

// Practice data for the admin test page, which never calls the server.
const PRACTICE_GAMES = [
  { gameid: 1, gamename: "Practice Day", gamedescription: "1" },
  { gameid: 2, gamename: "Practice Night", gamedescription: "2" },
];
const PRACTICE_GROUPS = [
  { id: 1, groupname: "Practice A" },
  { id: 2, groupname: "Practice B" },
];

const InsertHistory: React.FC<{ dummy?: boolean }> = ({ dummy = false }) => {
  const queueAccess = useQueueAccess();
  const { gameid, gamename, groupid, typ } = useParams<{
    gameid: string;
    gamename: string;
    groupid: string;
    typ: string;
  }>();
  const navigate = useNavigate();
  const { userId } = useUserStore();
  const today = moment().format("YYYY-MM-DD");

  const [selectedDate, setSelectedDate] = useUrlDate("date", today);
  const [inputValue, setInputValue] = useState("");
  const [groupedData, setGroupedData] = useState<{ [key: number]: NumberEntry[] }>({ 1: [], 2: [], 3: [] });
  const [types, setTypes] = useState<{ typeid: number; typename: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<HistoryMessage[]>([]);
  const [selectedTyp, setSelectedTyp] = useState<string>(urlParam("typ") || typ || "Open");
  const [games, setGames] = useState<IGame[]>([]);
  const [selectedGame, setSelectedGame] = useState<IGame | null>(null);
  const [userGroups, setUserGroups] = useState<IGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<IGroup | null>(null);
  useDocumentTitle(selectedGroup?.groupname);

  const [invalidLines, setInvalidLines] = useState<{ line: number; raw: string; reason: string }[]>([]);
  const [ambiguousLines, setAmbiguousLines] = useState<{ line: number; raw: string; reason: string }[]>([]);
  const [filledLines, setFilledLines] = useState<{ line: number; raw: string }[]>([]);
  const [pastedImagePreviews, setPastedImagePreviews] = useState<string[]>([]);
  const [extractingImages, setExtractingImages] = useState(false);
  const [readingLocally, setReadingLocally] = useState(false); // the first local read downloads the reader
  const [dropActive, setDropActive] = useState(false); // an image file is being dragged over the box
  const [cutPercent, setCutPercent] = useState(""); // practice-only: % taken off every parsed amount
  const [practiceMessages, setPracticeMessages] = useState<HistoryMessage[]>([]);
  const groupRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Between midnight and 9 AM, entering numbers is locked unless the selected date is explicitly
  // "Yesterday" — a guard against a tab left open overnight silently carrying on as if it were still
  // the day before. Ticks every 30s so the lock lifts on its own at 9 AM without a page refresh.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    return everyWhileVisible(() => setNowTick(Date.now()), 30000);
  }, []);
  const realYesterday = dayjs(nowTick).subtract(1, "day").format("YYYY-MM-DD");
  const dayLocked = !dummy && dayjs(nowTick).hour() < 9 && selectedDate !== realYesterday;
  const closedOn = useHolidays();
  const holiday = !dummy && closedOn(selectedGame?.gameid, selectedDate);
  // nothing can be entered while either applies
  const locked = dayLocked || holiday;
  const lockMessage = holiday
    ? `Holiday — ${selectedGame?.gamename.trim()} is closed on ${dayjs(selectedDate).format("dddd")}s. Nothing can be entered for it.`
    : "New day started — pick Yesterday's date to keep adding last night's numbers. Locked until 9:00 AM.";

  useEffect(() => {
    const fetchGamesAndGroups = async () => {
      if (dummy) {
        setGames(PRACTICE_GAMES as unknown as IGame[]);
        setUserGroups(PRACTICE_GROUPS as unknown as IGroup[]);
        return;
      }
      try {
        const stillLoggedIn = await checkAuthAndHandleLogout();
        if (!stillLoggedIn) return;
       const gamesResp: IGame[] = await getGames();
// same extract function locally
const extractSortKey = (g: IGame) => {
  const desc = (g as any).gamedescription || "";
  const m = String(desc).trim().match(/^(\d{1,2})/);
  if (m) return Number(m[1]);
  const m2 = String(g.gamename || "").trim().match(/^(\d{1,2})/);
  return m2 ? Number(m2[1]) : Number.MAX_SAFE_INTEGER;
};
setGames(gamesResp.slice().sort((a, b) => extractSortKey(a) - extractSortKey(b)));

        const groupsResponse = await apiClient.get(`/user/groups/${userId}`);
        setUserGroups(groupsResponse.data);
      } catch (error) {
        message.error("Failed to load games and groups");
        console.error("Error fetching games/groups:", error);
      }
    };
    fetchGamesAndGroups();
  }, [userId]);

  useEffect(() => {
    if (games.length > 0 && gameid) {
      const initialGame = games.find((game) => game.gameid.toString() === gameid);
      if (initialGame) setSelectedGame(initialGame);
    }
  }, [games, gameid]);

  useEffect(() => {
    if (userGroups.length > 0 && groupid) {
      const initialGroup = userGroups.find((group) => group.id.toString() === groupid);
      if (initialGroup) setSelectedGroup(initialGroup);
    }
  }, [userGroups, groupid]);
  // the path carries game and group once both are chosen; these keep a single pick too
  useUrlChoice("game", games, (g) => g.gameid, selectedGame, setSelectedGame);
  useUrlChoice("group", userGroups, (g) => g.id, selectedGroup, setSelectedGroup);
  useUrlSync({ typ: selectedTyp === "Open" ? null : selectedTyp });

  useEffect(() => {
    fetchTypes();
  }, []);

  // Keeps the address bar pointed at whatever's currently selected, not just what the page was
  // opened with, so refreshing, sharing the link, or using back/forward lands back on the same
  // game/group/type instead of whatever was first loaded.
  useEffect(() => {
    if (dummy || !selectedGame || !selectedGroup) return;
    const path = `/insert/${selectedGame.gameid}/${encodeURIComponent(selectedGame.gamename)}/${selectedGroup.id}/${encodeURIComponent(selectedGroup.groupname)}/${selectedTyp}`;
    navigate(path, { replace: true });
  }, [dummy, selectedGame, selectedGroup, selectedTyp, navigate]);

  useEffect(() => {
    groupRefs.current.forEach((ref) => {
      if (ref) ref.scrollTop = ref.scrollHeight;
    });
  }, [groupedData]);

  useEffect(() => {
    if (inputValue.trim()) validateAndGroupNumbers(inputValue);
    else {
      setGroupedData({ 1: [], 2: [], 3: [] });
      setInvalidLines([]);
      setAmbiguousLines([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputValue, selectedTyp, cutPercent]);

  const fetchTypes = async () => {
    if (dummy) return; // the default type names are used
    setLoading(true);
    try {
      const stillLoggedIn = await checkAuthAndHandleLogout();
      if (!stillLoggedIn) return;
      const response = await apiClient.get("/types");
      const formattedTypes = response.data.map((item: { gameid: number; gamename: string }) => ({
        typeid: item.gameid,
        typename: item.gamename.toLowerCase(),
      }));
      setTypes(formattedTypes);
    } catch (error) {
      console.error(error);
      message.error("Failed to fetch types");
    } finally {
      setLoading(false);
    }
  };

  const getHistory = async () => {
    if (dummy) {
      setMessages(practiceMessages);
      setIsOpen(true);
      return;
    }
    setHistoryLoading(true);
    try {
      if (!selectedGame || !selectedGroup) return;
      setMessages(
        await fetchMessageHistory({
          userId,
          gameid: selectedGame.gameid,
          groupid: selectedGroup.id,
          date: selectedDate,
          gamedescription: (selectedGame as { gamedescription?: string }).gamedescription,
        })
      );
      setIsOpen(true);
    } catch (error) {
      console.error("Error fetching history:", error);
      message.error("Failed to fetch history");
    } finally {
      setHistoryLoading(false);
    }
  };

  const getMapping = (length: number) => mappingFor(length, selectedTyp, types);

  const validateAndGroupNumbers = (input: string) => {
    const result = parseBets(input, { typ: selectedTyp, types, cutPercent: dummy ? parseFloat(cutPercent) || 0 : 0 });
    setGroupedData(result.grouped);
    setInvalidLines(result.invalids);
    setAmbiguousLines(result.ambigs);
    setFilledLines(result.filleds);
  };

  // ---------- Highlighting logic ----------
  // issueMap: exact trimmed-line strings -> issue kind. Handed to the editor, which turns it into
  // per-line CSS classes (a line decoration — see InsertHistoryEditor.tsx for why that's safe).
  const issueMap = React.useMemo(() => {
    const map = new Map<string, LineIssueKind>();
    invalidLines.forEach((l) => map.set(l.raw.trim(), "invalid"));
    ambiguousLines.forEach((l) => {
      const key = l.raw.trim();
      if (!map.has(key)) map.set(key, "ambig");
    });
    filledLines.forEach((l) => {
      const key = l.raw.trim();
      if (!map.has(key)) map.set(key, "filled");
    });
    return map;
  }, [invalidLines, ambiguousLines, filledLines]);

  // ---------- Paste-an-image-to-extract-text ----------
  // Reads the images with `extract` and appends the resulting lines to the input box.
  const extractFromImages = async (
    files: File[],
    extract: (files: File[]) => Promise<string>,
    emptyMessage = "No text could be extracted from the image(s).",
    failMessage = "Failed to extract text from image(s).",
    local = false
  ) => {
    if (files.length === 0) return;
    if (files.length > 2) {
      message.warning("You can use at most 2 images at a time.");
      return;
    }

    const previews = files.map((f) => URL.createObjectURL(f));
    setPastedImagePreviews(previews);
    setExtractingImages(true);
    setReadingLocally(local);

    try {
      const extractedText = await extract(files);
      if (extractedText) {
        setInputValue((prev) => (prev.trim() ? `${prev}\n${extractedText}` : extractedText));
      } else {
        message.warning(emptyMessage);
      }
    } catch (err) {
      console.error("Image extraction failed:", err);
      // an error without a response means the request never got through
      const unreachable = typeof err === "object" && err !== null && "isAxiosError" in err && !(err as { response?: unknown }).response;
      message.error(
        unreachable
          ? "Couldn't reach the server. Check your internet connection and try again."
          : failMessage
      );
    } finally {
      setExtractingImages(false);
      previews.forEach((url) => URL.revokeObjectURL(url));
      setPastedImagePreviews([]);
    }
  };

  // Sends the images to the server, which reads them with ChatGPT (handles handwriting too).
  const readWithAi = (endpoint: string) => async (files: File[]) => {
    const encoded = await Promise.all(files.map((f) => compressForUpload(f)));
    // a time limit, so a bad connection ends in an error instead of spinning for minutes
    const response = await apiClient.post(
      endpoint,
      { images: encoded.map((c) => ({ data: c.base64, mediaType: c.mediaType })) },
      { timeout: 60_000 }
    );
    return (response.data?.text as string) || "";
  };

  // Reads typed lists in the browser with OCR: free, instant and nothing is uploaded.
  const readWithOcr = async (files: File[]) => {
    const pairs: string[] = [];
    for (const file of files) pairs.push(...(await ocrBetPairs(file)));
    return pairs.join("\n");
  };

  // Pasting or dropping into the box only ever reads on this device. If it cannot, the person is
  // pointed to the ChatGPT button.
  const readInBox = (files: File[]) =>
    extractFromImages(
      files,
      readWithOcr,
      "No entries found. For handwriting, use the Paste image (ChatGPT) button instead.",
      "Couldn't read the image on this device. Use the Paste image (ChatGPT) button instead.",
      true
    );

  // Drag a downloaded image onto the box. Dragged text is left to the browser as usual.
  const draggedFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");
  const handleDragOver = (e: React.DragEvent) => {
    if (!draggedFiles(e)) return;
    e.preventDefault(); // without this the browser would open the dropped file instead
    e.dataTransfer.dropEffect = "copy";
    setDropActive(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDropActive(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    if (!draggedFiles(e)) return;
    e.preventDefault();
    setDropActive(false);
    const images = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) {
      message.warning("Only images can be dropped here.");
      return;
    }
    readInBox(images);
  };

  // Pictures picked from the device are read by ChatGPT, like pasted ones.
  const imageInput = useRef<HTMLInputElement>(null);
  const handleImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    e.target.value = ""; // so the same picture can be picked again
    extractFromImages(files, readWithAi("/extract-bet-image"));
  };

  // The Paste button sends the clipboard image to ChatGPT and fills the box above.
  const handlePasteButtonClick = async () => {
    try {
      const clipboardItems = await navigator.clipboard.read();
      const files: File[] = [];
      for (const item of clipboardItems) {
        const imageType = item.types.find((t) => t.startsWith("image/"));
        if (!imageType) continue;
        const blob = await item.getType(imageType);
        files.push(new File([blob], "pasted-image", { type: imageType }));
      }
      if (files.length === 0) {
        message.warning("No image found on the clipboard.");
        return;
      }
      extractFromImages(files, readWithAi("/extract-bet-image"));
    } catch (err) {
      console.error("Clipboard read failed:", err);
      message.error("Couldn't read an image from the clipboard. Copy an image first, then click Paste.");
    }
  };

  // a pana group goes on its own line at the end of the box
  const insertPana = (line: string) => setInputValue((prev) => (prev.trim() ? `${prev}\n${line}` : line));

  // Runs on every edit the editor reports. Unlike the old textarea version, there is no cursor
  // math here at all: CodeMirror automatically maps the existing selection through any change
  // that doesn't touch it, so only the specific lines that actually need rewriting (header
  // stripping, autofill) are patched — never the line the cursor is currently on — and the cursor
  // simply stays where the person left it, by construction, rather than by us recomputing it.
  const handleEditorChange = (rawText: string, currentLine: number, view: EditorView) => {
    const cleaned = rawText
      .split(/\r?\n/)
      .map((line) => line.replace(HEADER_RE, ""))
      .join("\n");

    const needsFilling = /^[0-9A-Za-z]+[=\-\+\:\;\,\.xX]$/m.test(cleaned);
    // The line the cursor is on may still be mid-typed (e.g. "43-1" on the way to "43-10"), so it
    // must never be used as the source value for earlier bare/incomplete lines — only as a target
    // — and fillWithNextValue already leaves it untouched as a target too.
    const normalized = needsFilling ? fillWithNextValue(cleaned, currentLine) : cleaned;

    if (normalized !== rawText) {
      const rawLines = rawText.split("\n");
      const normLines = normalized.split("\n");
      const changes: { from: number; to: number; insert: string }[] = [];
      let pos = 0;
      for (let i = 0; i < rawLines.length; i++) {
        const lineLen = rawLines[i].length;
        const nextLine = normLines[i] ?? "";
        if (rawLines[i] !== nextLine) changes.push({ from: pos, to: pos + lineLen, insert: nextLine });
        pos += lineLen + 1;
      }
      if (changes.length > 0) view.dispatch({ changes });
    }

    setInputValue(normalized);
  };

  // ---------- Submit ----------
  const handleSubmit = async () => {
    if (locked) {
      message.error(lockMessage);
      return;
    }
    if (!selectedGame || !selectedGroup) {
      message.error("Please select a game and group.");
      return;
    }
    if (invalidLines.length > 0) {
      message.error("Cannot submit: unresolved parse errors in input.");
      return;
    }
    if (ambiguousLines.length > 0) {
      message.error("Cannot submit: fix the yellow-marked lines first.");
      return;
    }
    const allFilled = Object.values(groupedData).every((group) => group.every((item) => item.amount > 0 && item.typeid));
    if (!allFilled) {
      message.error("Please fill all amount fields.");
      return;
    }

    const payload = {
      data: Object.values(groupedData)
        .flat()
        .map((item) => ({
          flag: "I",
          createdat: dayjs().format("YYYY-MM-DD HH:mm:ss"),
          number: item.number,
          gameid: selectedGame.gameid,
          game: selectedGame.gamename,
          typeid: item.typeid,
          type: item.type,
          amount: item.amount,
          uid: userId,
          group: selectedGroup.id,
          grpname: selectedGroup.groupname,
          gamedate: selectedDate,
        })),
      messageData: {
        createdat: dayjs().format("YYYY-MM-DD HH:mm:ss"),
        gameid: selectedGame.gameid,
        uid: userId,
        group: selectedGroup.id,
        gamedate: selectedDate,
        message: inputValue,
      },
    };

    if (dummy) {
      // practice mode: keep the entry on this page only
      setPracticeMessages((prev) => [
        ...prev,
        { id: Date.now(), created_at: new Date().toISOString(), message: inputValue, gameid: selectedGame.gameid, groupid: selectedGroup.id, userid: 0, gamedate: selectedDate },
      ]);
      message.success(`Practice only: ${payload.data.length} entries checked, nothing was saved.`);
      setGroupedData({ 1: [], 2: [], 3: [] });
      setInputValue("");
      setInvalidLines([]);
      setAmbiguousLines([]);
      return;
    }

    setLoading(true);
    try {
      await apiClient.post("/createorupdatedata", payload);
      message.success("Data submitted successfully!");
      setGroupedData({ 1: [], 2: [], 3: [] });
      setInputValue("");
      setInvalidLines([]);
      setAmbiguousLines([]);
    } catch (error) {
      console.error(error);
      message.error("Failed to submit data");
    } finally {
      setLoading(false);
    }
  };

  const disabledDate = (current: dayjs.Dayjs | null) => {
    if (!current) return false;
    const todayEnd = dayjs().endOf("day");
    const earliest = dayjs().subtract(30, "day").startOf("day");
    return current.isAfter(todayEnd, "day") || current.isBefore(earliest, "day");
  };

  const entries = Object.values(groupedData).flat();
  const entryTotal = entries.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);

  // Red (invalid) and yellow (ambiguous) lines both block Update: a yellow line may have been
  // dropped from the entries entirely (e.g. a lone "1" amount), so submitting past it would
  // silently save fewer entries than were typed. Green "auto-filled" lines are informational only.
  const isBlocked = invalidLines.length > 0 || ambiguousLines.length > 0 || Object.values(groupedData).flat().length === 0;

  // Folds every entry for the same number (e.g. jodi 00 typed on several lines) into one
  // number+total pair, each total already carrying that line's cut.
  const sumByNumber = (numbers: NumberEntry[]) => {
    const totals = new Map<string, { number: string; count: number; total: number }>();
    numbers.forEach((item) => {
      const existing = totals.get(item.number);
      const amount = Number(item.amount) || 0;
      if (existing) {
        existing.count += 1;
        existing.total += amount;
      } else {
        totals.set(item.number, { number: item.number, count: 1, total: amount });
      }
    });
    return [...totals.values()].sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  };

  // Practice mode only: a number typed across several lines shows as one row here with every
  // entry folded into it, so the cumulative total is visible at a glance instead of scrolling
  // through duplicates. A number typed only once has nothing to fold, so it's left out here and
  // stays in the editable list below instead.
  const duplicateNumbers = (numbers: NumberEntry[]) => sumByNumber(numbers).filter((t) => t.count > 1);

  // Copies one type's table as plain text -- one number-amount line per unique number (same
  // numbers typed on several lines folded into their cumulative total), cut already applied, no
  // type header or total.
  const copyGroupTable = async (typename: string, numbers: NumberEntry[]) => {
    const text = sumByNumber(numbers)
      .map((c) => `${c.number}-${c.total}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      message.success(`${typename.toUpperCase()} table copied`);
    } catch (err) {
      console.error("Copy failed:", err);
      message.error("Failed to copy");
    }
  };

  return (
    <div className="insert-history-page card-container">
      {!dummy && (
        <div className="header">
          <Link to={`/userGames`}>Games</Link>
          <Link to={`/insert/${gameid}/${gamename}`} className="active">
            INSERT
          </Link>
          <Link to={`/history/${gameid}/${gamename}`}>HISTORY</Link>
          <Link to={`/data/${gameid}/${gamename}`}>TOTAL</Link>
          {queueAccess && <Link to="/queue-insert">QUEUE</Link>}
        </div>
      )}

      <HistoryModal open={isOpen} messages={messages} typ={selectedTyp === "Close" ? "Close" : "Open"} onClose={() => setIsOpen(false)} onRefresh={getHistory} />

      {!dummy && (
      <div className="history-toolbar">
        <div className="history-toolbar__date">
          <DatePicker
            value={dayjs(selectedDate)}
            onChange={(date) => date && setSelectedDate(date.format("YYYY-MM-DD"))}
            disabledDate={disabledDate}
            allowClear={false}
            className="history-toolbar__date-picker"
          />
          <div className="history-toolbar__quick">
            <Button className="btn-ghost btn-responsive" onClick={() => setSelectedDate(dayjs().format("YYYY-MM-DD"))}>
              Today
            </Button>
            <Button className="btn-ghost btn-responsive" onClick={() => setSelectedDate(dayjs().subtract(1, "day").format("YYYY-MM-DD"))}>
              Yesterday
            </Button>
          </div>
        </div>

        <div className="history-toolbar__filters">
          <div className="history-toolbar__field">
            <label>Game</label>
            <Select {...searchProps}
              placeholder="Select Game"
              value={selectedGame ? selectedGame.gameid : undefined}
              onChange={(value: number) => setSelectedGame(games.find((g) => g.gameid === value) || null)}
              className="history-toolbar__select"
            >
              {games.map((game) => (
                <Select.Option key={game.gameid} value={game.gameid}>
                  {game.gamename}
                </Select.Option>
              ))}
            </Select>
          </div>

          <div className="history-toolbar__field">
            <label>Group</label>
            <Select {...searchProps}
              placeholder="Select Group"
              value={selectedGroup ? selectedGroup.id : undefined}
              onChange={(value: number) => setSelectedGroup(userGroups.find((g) => g.id === value) || null)}
              className="history-toolbar__select"
            >
              {userGroups.map((group) => (
                <Select.Option key={group.id} value={group.id}>
                  {group.groupname}
                </Select.Option>
              ))}
            </Select>
          </div>

          <div className="history-toolbar__field history-toolbar__field--compact">
            <label>Type</label>
            <Select {...searchProps} value={selectedTyp} onChange={(value) => setSelectedTyp(value)} className="history-toolbar__select">
              <Select.Option value="Open">Open</Select.Option>
              <Select.Option value="Close">Close</Select.Option>
            </Select>
          </div>

          <Button
            type="primary"
            className="btn-responsive"
            onClick={getHistory}
            loading={historyLoading}
            disabled={!selectedGroup || !selectedGame}
          >
            Fetch History
          </Button>
          <CalculatorButton className="btn-ghost btn-responsive" />
        </div>
      </div>
      )}

      <div className="containerx">
        {/* Left Input Section */}
        <div className="input-section">
          <div
            className={`input-shell ${invalidLines.length > 0 ? "input-shell--error" : ""} ${dropActive ? "input-shell--drop" : ""} ${locked ? "input-shell--locked" : ""}`}
            data-blocker={locked ? lockMessage : undefined}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <InsertHistoryEditor
              value={inputValue}
              onValueChange={handleEditorChange}
              issueMap={issueMap}
              onPasteImages={readInBox}
              // on trial, on the practice page only
              breakAfterBrackets={dummy}
              className="input-editor"
              disabled={locked}
            />
          </div>

          <div className="image-buttons">
            <Button
              className="btn-ghost btn-responsive"
              onClick={handlePasteButtonClick}
              disabled={extractingImages || locked}
            >
              Paste image (ChatGPT)
            </Button>
            <Button
              className="btn-ghost image-buttons__upload"
              icon={<PictureOutlined />}
              onClick={() => imageInput.current?.click()}
              disabled={extractingImages || locked}
              aria-label="Upload image"
              title="Upload image"
            />
            <input ref={imageInput} type="file" accept="image/*" multiple hidden onChange={handleImagePicked} />
          </div>

          <PanaButtons disabled={locked} onInsert={insertPana} />

          {dummy && (
            <div className="cut-percent-row">
              <label>Cut</label>
              <Input
                className="cut-percent-row__input"
                size="middle"
                value={cutPercent}
                onChange={(e) => setCutPercent(e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="0"
                suffix="%"
                aria-label="Cut percentage taken off every amount"
              />
            </div>
          )}

          {(extractingImages || pastedImagePreviews.length > 0) && (
            <div className="pasted-images-row">
              {pastedImagePreviews.map((src, i) => (
                <img key={i} src={src} alt="Pasted bet slip" className="pasted-image-thumb" />
              ))}
              {extractingImages && (
                <span className="pasted-images-status">
                  <Spin size="small" /> Extracting text from image{pastedImagePreviews.length > 1 ? "s" : ""}…
                  {readingLocally && " (the first time can take a while on a slow connection)"}
                </span>
              )}
            </div>
          )}

          <div className="entry-total" data-testid="entry-total">
            <span>Total</span>
            <strong>{new Intl.NumberFormat("en-IN").format(entryTotal)}</strong>
            <small>
              {entries.length} entr{entries.length === 1 ? "y" : "ies"}
            </small>
          </div>

          {!dummy && (
          <Button type="primary" className="btn-responsive" onClick={handleSubmit} loading={loading} disabled={isBlocked || locked}>
            Update
          </Button>
          )}

          {/* Compact banner message only — no line numbers */}
          <div className="validation-banner">
            {invalidLines.length + ambiguousLines.length > 0 ? (
              <div
                className={`validation-banner__card ${
                  invalidLines.length > 0 ? "validation-banner__card--error" : "validation-banner__card--warn"
                }`}
              >
                <div
                  className={`validation-banner__text ${
                    invalidLines.length > 0 ? "validation-banner__text--error" : "validation-banner__text--warn"
                  }`}
                >
                  Possible errors detected — fix the underlined parts in the input.
                </div>
              </div>
            ) : dummy ? null : (
              <div className="validation-banner__card validation-banner__card--success">
                <div className="validation-banner__text validation-banner__text--success">No parse issues detected.</div>
              </div>
            )}
          </div>
        </div>

        {/* Right Table Section */}
        <div className="table-section">
          {loading ? (
            <Spin size="large" />
          ) : Object.entries(groupedData).length > 0 ? (
            Object.entries(groupedData).map(([length, numbers], idx) => {
              if (numbers.length === 0) return null;
              const dupes = dummy ? duplicateNumbers(numbers) : [];
              const dupeNums = new Set(dupes.map((d) => d.number));
              const editableEntries = numbers
                .map((item, index) => ({ item, index }))
                .filter(({ item }) => !dupeNums.has(item.number));
              return (
                <div className="group" key={length}>
                  <h3 className="group-header">
                    <span className="group-header__title">{getMapping(Number(length))?.typename.toUpperCase()}</span>
                    <span className="group-header__right">
                      <span className="group-total">{new Intl.NumberFormat("en-IN").format(numbers.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))}</span>
                      <Button
                        size="small"
                        className="group-copy-btn"
                        onClick={() => copyGroupTable(getMapping(Number(length))?.typename || "", numbers)}
                      >
                        Copy
                      </Button>
                    </span>
                  </h3>
                  {dupes.length > 0 && (
                    <div className="group-cumulative">
                      <h4 className="group-cumulative__title">Cumulative by number</h4>
                      {dupes.map((c) => (
                        <div key={c.number} className="group-cumulative__row">
                          <span className="group-cumulative__number">{c.number}</span>
                          <span className="group-cumulative__total">{new Intl.NumberFormat("en-IN").format(c.total)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="scroll-container" ref={(el) => (groupRefs.current[idx] = el)}>
                    {editableEntries.map(({ item, index }) => (
                      <div key={index} className="row">
                        <span>{item.number}</span>
                        <Input
                          type="text"
                          value={new Intl.NumberFormat("en-IN").format(item.amount)}
                          onFocus={(e: React.FocusEvent<HTMLInputElement>) => (e.target.value = item.amount.toString())}
                          onBlur={(e: React.FocusEvent<HTMLInputElement>) => (e.target.value = new Intl.NumberFormat("en-IN").format(item.amount))}
                          onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                            setGroupedData((prev) => ({
                              ...prev,
                              [length]: prev[Number(length)].map((el, i) => (i === index ? { ...el, amount: Number(e.target.value.replace(/,/g, "")) } : el)),
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="placeholder">No data available</div>
          )}
        </div>
      </div>
    </div>
  );
};

export default InsertHistory;
