import React, { useState, useEffect, useRef } from "react";
import { Input, Button, message, Spin, Select, Card, Modal, DatePicker, Dropdown } from "antd";
import type { MenuProps } from "antd";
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
import { compressForUpload } from "./utils/imageCompress";
import { ocrBetPairs } from "./utils/ocr";
import { searchProps } from "./utils/selectSearch";
import InsertHistoryEditor, { LineIssueKind } from "./InsertHistoryEditor";
import type { EditorView } from "@codemirror/view";

interface NumberEntry {
  number: string;
  type: string;
  amount: number;
  typeid?: number;
}
interface GameMessage {
  id: number;
  created_at: string;
  message: string;
  gameid: number;
  groupid: number;
  userid: number;
  gamedate: string;
}

// Practice data for the admin test page, which never calls the server.
const PRACTICE_GAMES = [
  { gameid: 1, gamename: "Practice Day", gamedescription: "1" },
  { gameid: 2, gamename: "Practice Night", gamedescription: "2" },
];
const PRACTICE_GROUPS = [
  { id: 1, groupname: "Practice A" },
  { id: 2, groupname: "Practice B" },
];

// The standard single/double/triple pana charts, grouped by digit (digit = the numbers' digit sum
// mod 10). Clicking a digit inserts that whole group as one "numbers=amount" line, which the parser
// above already reads as a shared-amount group.
const SP_PANA: Record<string, string> = {
  "0": "127.136.145.190.235.280.370.389.460.479.569.578",
  "1": "137.128.146.236.245.290.380.470.489.560.678.579",
  "2": "129.138.147.156.237.246.345.390.480.570.589.679",
  "3": "120.139.148.157.238.247.256.346.490.580.670.689",
  "4": "130.149.158.167.239.248.257.347.356.590.680.789",
  "5": "140.159.168.230.249.258.267.348.357.456.690.780",
  "6": "123.150.169.178.240.259.268.349.358.367.457.790",
  "7": "124.160.179.250.269.278.340.359.368.458.467.890",
  "8": "125.134.170.189.260.279.350.369.378.459.468.567",
  "9": "126.135.180.234.270.289.360.379.450.459.478.568",
};
const DP_PANA: Record<string, string> = {
  "0": "118.226.244.299.334.488.668.677.550",
  "1": "119.155.227.335.344.399.588.669.100",
  "2": "110.228.255.336.499.660.688.778.200",
  "3": "166.229.337.355.445.599.779.788.300",
  "4": "112.220.266.338.446.455.699.770.400",
  "5": "113.122.177.339.366.447.799.889.500",
  "6": "114.277.330.448.466.556.880.899.600",
  "7": "115.133.188.223.377.449.557.566.700",
  "8": "116.224.233.288.440.477.558.990.800",
  "9": "117.144.199.225.388.559.577.667.900",
};
const TP_PANA = "000.111.222.333.444.555.666.777.888.999";

const InsertHistory: React.FC<{ dummy?: boolean }> = ({ dummy = false }) => {
  const { gameid, gamename, groupid, typ } = useParams<{
    gameid: string;
    gamename: string;
    groupid: string;
    typ: string;
  }>();
  const navigate = useNavigate();
  const { userId } = useUserStore();
  const today = moment().format("YYYY-MM-DD");

  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [inputValue, setInputValue] = useState("");
  const [groupedData, setGroupedData] = useState<{ [key: number]: NumberEntry[] }>({ 1: [], 2: [], 3: [] });
  const [types, setTypes] = useState<{ typeid: number; typename: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<GameMessage[]>([]);
  const [selectedTyp, setSelectedTyp] = useState<string>(typ || "Open");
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
  const [panaAmount, setPanaAmount] = useState("10"); // shared amount used by the SP/DP/TP quick-insert buttons
  const [cutPercent, setCutPercent] = useState(""); // practice-only: % taken off every parsed amount
  const [practiceMessages, setPracticeMessages] = useState<GameMessage[]>([]);
  const groupRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Between midnight and 9 AM, entering numbers is locked unless the selected date is explicitly
  // "Yesterday" — a guard against a tab left open overnight silently carrying on as if it were still
  // the day before. Ticks every 30s so the lock lifts on its own at 9 AM without a page refresh.
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  const realYesterday = dayjs(nowTick).subtract(1, "day").format("YYYY-MM-DD");
  const dayLocked = !dummy && dayjs(nowTick).hour() < 9 && selectedDate !== realYesterday;
  const dayLockMessage = "New day started — pick Yesterday's date to keep adding last night's numbers. Locked until 9:00 AM.";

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
      const payload = {
        gameid: selectedGame?.gameid,
        userid: userId,
        groupid: selectedGroup?.id,
        date: selectedDate,
      };
      const response = await apiClient.post("/get/messages", payload);
      if (response.data) {
        const sortedMessages = response.data.sort((a: GameMessage, b: GameMessage) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        setMessages(sortedMessages);
        setIsOpen(true);
      }
    } catch (error) {
      console.error("Error fetching history:", error);
      message.error("Failed to fetch history");
    } finally {
      setHistoryLoading(false);
    }
  };

  const getMapping = (length: number) => {
    if (selectedTyp === "Open") {
      if (length === 1) return types.find((t) => t.typename === "open") || { typeid: 1, typename: "open" };
      if (length === 2) return types.find((t) => t.typename === "jodi") || { typeid: 2, typename: "jodi" };
      if (length === 3) return types.find((t) => t.typename === "open pana") || { typeid: 3, typename: "open pana" };
    } else {
      if (length === 1) return types.find((t) => t.typename === "close") || { typeid: 4, typename: "close" };
      if (length === 3) return types.find((t) => t.typename === "close pana") || { typeid: 5, typename: "close pana" };
    }
    return null;
  };

  const isValidNumber = (num: string) => {
    if (!/^\d+$/.test(num) || num.length > 3) return false;
    if (num.length === 2 && selectedTyp !== "Open") return false;
    if (num.length === 3) {
      const digits = num.split("").map(Number);
      return isValidThreeDigit(digits);
    }
    return true;
  };

  const isValidThreeDigit = (digits: number[]) => {
    const priority: { [key: number]: number } = {
      0: 10,
      9: 9,
      8: 8,
      7: 7,
      6: 6,
      5: 5,
      4: 4,
      3: 3,
      2: 2,
      1: 1,
    };
    return digits.every((d, i, arr) => i === 0 || priority[arr[i - 1]] <= priority[d]);
  };

  // A run of bare "key only" lines (no amount, no separator) sitting between two plain key-amount
  // lines inherits their amount, the same way a handwritten bracket group shares one amount across
  // several keys — just written one key per line instead of a "-amount" on every line. Only plain
  // single-key-amount lines are used as the anchors; if both sides disagree, nothing is guessed.
  const resolveBareGroups = (rawLines: string[]): string[] => {
    const trimmed = rawLines.map((l) => l.trim());
    const isSeparatorLine = (ln: string) => /^[\s=+\-_*#]{2,}$/.test(ln);
    // A bare key, with or without a trailing separator and no amount yet (e.g. a line left as "37-"
    // because the live autofill hasn't had a chance to resolve it, or was typed that way on purpose).
    const bareKey = (ln: string): string | null => {
      const m = ln.match(/^(\d{1,3})[.\-=:xX]?$/);
      return m ? m[1] : null;
    };
    const isBareNumber = (ln: string) => bareKey(ln) !== null;

    // Mirrors the main parser below: a bare number right after a row of dashes/equals is a header
    // index (e.g. a "0" before a group block), never part of a shared-amount run.
    const excluded = new Array(trimmed.length).fill(false);
    let prevNonEmptyIdx = -1;
    for (let i = 0; i < trimmed.length; i++) {
      const line = trimmed[i];
      if (line === "") continue;
      if (isSeparatorLine(line)) {
        prevNonEmptyIdx = i;
        continue;
      }
      if (isBareNumber(line) && prevNonEmptyIdx >= 0 && isSeparatorLine(trimmed[prevNonEmptyIdx])) {
        excluded[i] = true;
      }
      prevNonEmptyIdx = i;
    }

    const simplePairAmount = (ln: string): number | null => {
      const m = ln.match(/^\d{1,3}\s*[.\-=:xX]\s*(\d[\d,.]*)$/);
      if (!m) return null;
      const amt = parseInt(m[1].replace(/,/g, ""), 10);
      return Number.isFinite(amt) && amt > 1 ? amt : null;
    };

    const out = rawLines.slice();
    let i = 0;
    while (i < trimmed.length) {
      if (trimmed[i] === "" || excluded[i] || !isBareNumber(trimmed[i])) {
        i++;
        continue;
      }
      const runStart = i;
      let j = i;
      while (j < trimmed.length && (trimmed[j] === "" || (isBareNumber(trimmed[j]) && !excluded[j]))) j++;
      const runEnd = j - 1;

      let before = runStart - 1;
      while (before >= 0 && trimmed[before] === "") before--;
      let after = runEnd + 1;
      while (after < trimmed.length && trimmed[after] === "") after++;

      const beforeAmt = before >= 0 ? simplePairAmount(trimmed[before]) : null;
      const afterAmt = after < trimmed.length ? simplePairAmount(trimmed[after]) : null;
      const amount =
        beforeAmt !== null && afterAmt !== null ? (beforeAmt === afterAmt ? beforeAmt : null) : beforeAmt ?? afterAmt;

      if (amount !== null) {
        for (let k = runStart; k <= runEnd; k++) {
          const key = bareKey(trimmed[k]);
          if (key !== null) out[k] = `${key}-${amount}`;
        }
      }
      i = j;
    }
    return out;
  };

  // ---------- Parser (same logic you required) ----------
  const validateAndGroupNumbers = (input: string) => {
    const rawLines = input.split(/\r?\n/);
    const lines = resolveBareGroups(rawLines);
    // Lines resolveBareGroups rewrote (a bare key or "key-" picked up its amount from the group) —
    // highlighted so it's visible the amount wasn't typed on that line itself.
    const filleds: { line: number; raw: string }[] = [];
    lines.forEach((resolved, idx) => {
      if (resolved.trim() !== rawLines[idx].trim()) filleds.push({ line: idx, raw: rawLines[idx] });
    });
    const validNumbers: { [key: number]: NumberEntry[] } = { 1: [], 2: [], 3: [] };
    const invalids: { line: number; raw: string; reason: string }[] = [];
    const ambigs: { line: number; raw: string; reason: string }[] = [];
    // Practice mode only: shaves the given % off every parsed amount before it reaches the table,
    // so testing a cut doesn't require re-typing the whole list.
    const cutPct = dummy ? parseFloat(cutPercent) || 0 : 0;
    // A raw cut result of 10 or under always rounds UP to the next 5 (so e.g. 1 or 7 never rounds
    // down to 0 or 5 respectively) — above 10 it rounds to the nearest 5 the usual way.
    const applyCut = (amt: number) => {
      if (cutPct <= 0) return amt;
      const raw = amt * (1 - cutPct / 100);
      return raw <= 10 ? Math.ceil(raw / 5) * 5 : Math.round(raw / 5) * 5;
    };

    const isSeparatorLine = (ln: string) => /^[\s=+\-_*#]{2,}$/.test(ln.trim());
    let prevNonEmptyIdx = -1;

    for (let i = 0; i < lines.length; i++) {
      const rawLine = rawLines[i];
      const line = lines[i].trim();
      if (line === "") continue;

      if (isSeparatorLine(line)) {
        prevNonEmptyIdx = i;
        continue;
      }
      if (/^\d+$/.test(line) && prevNonEmptyIdx >= 0 && isSeparatorLine(lines[prevNonEmptyIdx])) {
        prevNonEmptyIdx = i;
        continue;
      }

      const tokens = line.match(/\d+/g);
      if (tokens && tokens.length >= 2) {
        const amountStr = tokens[tokens.length - 1];
        const numberTokens = tokens.slice(0, tokens.length - 1);
        const amount = parseInt(amountStr.replace(/[,]/g, ""), 10);
        if (Number.isNaN(amount) || amount <= 0) {
          invalids.push({ line: i, raw: rawLine, reason: "invalid amount (last token)" });
          prevNonEmptyIdx = i;
          continue;
        }
        if (amount === 1) {
          ambigs.push({ line: i, raw: rawLine, reason: "amount of 1 is usually a misread shared/bracket amount — please verify" });
          prevNonEmptyIdx = i;
          continue;
        }

        let anyInvalidNum = false;
        numberTokens.forEach((num) => {
          if (isValidNumber(num)) {
            const len = num.length;
            const mapping = getMapping(len);
            if (mapping) {
              validNumbers[len].push({
                number: num,
                type: mapping.typename,
                amount: applyCut(amount),
                typeid: mapping.typeid,
              });
            } else {
              ambigs.push({ line: i, raw: rawLine, reason: `no mapping for length ${len}` });
            }
          } else {
            anyInvalidNum = true;
          }
        });

        if (anyInvalidNum) invalids.push({ line: i, raw: rawLine, reason: "one or more numbers invalid for selected type" });
        prevNonEmptyIdx = i;
        continue;
      }

      const pairMatch = line.match(/^\s*(\d{1,3})\s*[.\-=:xX]\s*(\d[\d,.]*)\s*$/);
      if (pairMatch) {
        const num = pairMatch[1];
        const amtStr = pairMatch[2].replace(/,/g, "");
        const amt = parseInt(amtStr, 10);
        if (amt === 1) {
          ambigs.push({ line: i, raw: rawLine, reason: "amount of 1 is usually a misread shared/bracket amount — please verify" });
          prevNonEmptyIdx = i;
          continue;
        }
        if (isValidNumber(num) && !Number.isNaN(amt) && amt > 0) {
          const len = num.length;
          const mapping = getMapping(len);
          if (mapping) {
            validNumbers[len].push({
              number: num,
              type: mapping.typename,
              amount: applyCut(amt),
              typeid: mapping.typeid,
            });
          } else {
            ambigs.push({ line: i, raw: rawLine, reason: "no mapping found for number length" });
          }
        } else {
          invalids.push({ line: i, raw: rawLine, reason: "invalid number or amount" });
        }
        prevNonEmptyIdx = i;
        continue;
      }

      const groupMatch = line.match(/([\d*\s,.\-+:*]+?)\s*(?:\(\s*([0-9][\d,]*)\s*\)|\/\s*([0-9][\d,]*)|=\s*([0-9][\d,]*))$/);
      if (groupMatch) {
        const rawNums = groupMatch[1];
        const amountStr = (groupMatch[2] || groupMatch[3] || groupMatch[4] || "").replace(/,/g, "");
        const amount = parseInt(amountStr, 10);
        if (Number.isNaN(amount) || amount <= 0) {
          invalids.push({ line: i, raw: rawLine, reason: "invalid trailing amount" });
          prevNonEmptyIdx = i;
          continue;
        }
        if (amount === 1) {
          ambigs.push({ line: i, raw: rawLine, reason: "amount of 1 is usually a misread shared/bracket amount — please verify" });
          prevNonEmptyIdx = i;
          continue;
        }
        const numbers = rawNums.replace(/[,.\-\+:*xX]+/g, " ").trim().split(/\s+/).filter(Boolean);
        let anyInvalid = false;
        numbers.forEach((num) => {
          const cleaned = (num.match(/\d+/) || [""])[0];
          if (isValidNumber(cleaned)) {
            const len = cleaned.length;
            const mapping = getMapping(len);
            if (mapping) {
              validNumbers[len].push({
                number: cleaned,
                type: mapping.typename,
                amount: applyCut(amount),
                typeid: mapping.typeid,
              });
            } else {
              ambigs.push({ line: i, raw: rawLine, reason: `no mapping for length ${len}` });
            }
          } else {
            anyInvalid = true;
          }
        });
        if (anyInvalid) invalids.push({ line: i, raw: rawLine, reason: "one or more numbers invalid in group" });
        prevNonEmptyIdx = i;
        continue;
      }

      // \b(\d{1,3})\b can never match inside a longer digit run — there's no word boundary between
      // two adjacent digits — so a bare 4+ digit number with no amount ("1234" on its own line)
      // matched nothing here and silently fell through every check below with no flag at all. Use
      // the actual digit runs instead, same as the tokens branch above.
      const digitRuns = line.match(/\d+/g) || [];
      if (digitRuns.length === 1) {
        if (digitRuns[0].length > 3) {
          invalids.push({ line: i, raw: rawLine, reason: "numbers can only be up to 3 digits" });
        } else {
          ambigs.push({ line: i, raw: rawLine, reason: "single number with no amount" });
        }
        prevNonEmptyIdx = i;
        continue;
      }
      if (digitRuns.length > 1) {
        ambigs.push({ line: i, raw: rawLine, reason: "multiple numbers with no clear amount" });
        prevNonEmptyIdx = i;
        continue;
      }

      prevNonEmptyIdx = i;
    }

    setGroupedData(validNumbers);
    setInvalidLines(invalids);
    setAmbiguousLines(ambigs);
    setFilledLines(filleds);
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

  // Appends one SP/DP/TP group ("numbers=amount") to the input box, same as an image extraction would.
  const insertPana = (numbers: string) => {
    const amount = panaAmount.trim() || "10";
    const line = `${numbers}=${amount}`;
    setInputValue((prev) => (prev.trim() ? `${prev}\n${line}` : line));
  };

  // Each dropdown stays open after a click instead of closing, so several digits/numbers can be
  // inserted one after another without reopening it every time; it only closes on an outside
  // click, Escape, or the toggle button itself.
  const [spOpen, setSpOpen] = useState(false);
  const [dpOpen, setDpOpen] = useState(false);
  const [tpOpen, setTpOpen] = useState(false);

  // antd closes the dropdown as part of handling the same click that reaches this onClick, so
  // reopening it here runs first and gets overwritten by that close right after -- deferring to
  // a macrotask runs this once the click has fully finished closing it.
  const reopen = (setOpen: (open: boolean) => void) => setTimeout(() => setOpen(true), 0);

  const digitMenu = (chart: Record<string, string>, setOpen: (open: boolean) => void): MenuProps => ({
    items: Object.keys(chart).map((digit) => ({ key: digit, label: digit })),
    onClick: ({ key }) => {
      insertPana(chart[key]);
      reopen(setOpen);
    },
  });
  // Every individual triple-pana number is its own option, plus a bulk "insert all" at the top.
  const tpMenu: MenuProps = {
    items: [
      { key: "all", label: "000 · 111 · 222 · … · 999" },
      { type: "divider" },
      ...TP_PANA.split(".").map((num) => ({ key: num, label: num })),
    ],
    onClick: ({ key }) => {
      insertPana(key === "all" ? TP_PANA : key);
      reopen(setTpOpen);
    },
  };

  // Chat-export style timestamp prefixes stripped from pasted content. WhatsApp Web/desktop
  // copies as "[10/9/24, 11:30:45 PM] John:"; the WhatsApp mobile app instead copies as
  // "10/9/24, 11:30 PM - John:" (no brackets, a dash before the name) — both are matched here,
  // with or without seconds in the time.
  const HEADER_RE =
    /^\s*(?:\[\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APMapm]{2})?\s*\]|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APMapm]{2})?\s*-)\s*[^:]*:\s*/;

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
    if (dayLocked) {
      message.error(dayLockMessage);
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
        </div>
      )}

      <Modal title={<span className="modal-title">Insert History</span>} open={isOpen} onCancel={() => setIsOpen(false)} footer={null} centered width={600}>
        <div className="modal-body-content h-96 overflow-y-auto flex flex-col gap-2 p-2" onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
          {messages.map((msg) => (
            <Card key={msg.id} className="history-message-card">
              <Card.Meta
                title={
                  <div className="whitespace-pre">
                            {msg.message.replace(/\r\n/g, '\n').split('\n').map((line, index) => (
  <div key={index}>{line}</div>
))}
                  </div>
                }
                description={dayjs(msg.created_at).format("hh:mm A")}
              />
            </Card>
          ))}
        </div>
      </Modal>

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
            className={`input-shell ${invalidLines.length > 0 ? "input-shell--error" : ""} ${dropActive ? "input-shell--drop" : ""} ${dayLocked ? "input-shell--locked" : ""}`}
            data-blocker={dayLocked ? dayLockMessage : undefined}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <InsertHistoryEditor
              value={inputValue}
              onValueChange={handleEditorChange}
              issueMap={issueMap}
              onPasteImages={readInBox}
              className="input-editor"
              disabled={dayLocked}
            />
          </div>

          <Button
            className="btn-ghost btn-responsive"
            onClick={handlePasteButtonClick}
            disabled={extractingImages || dayLocked}
          >
            Paste image (ChatGPT)
          </Button>

          <div className="pana-quick-row">
            <Dropdown
              menu={digitMenu(SP_PANA, setSpOpen)}
              trigger={["click"]}
              open={spOpen && !dayLocked}
              onOpenChange={setSpOpen}
              getPopupContainer={() => document.body}
              disabled={dayLocked}
            >
              <Button className="btn-ghost btn-responsive" disabled={dayLocked}>SP ▾</Button>
            </Dropdown>
            <Dropdown
              menu={digitMenu(DP_PANA, setDpOpen)}
              trigger={["click"]}
              open={dpOpen && !dayLocked}
              onOpenChange={setDpOpen}
              getPopupContainer={() => document.body}
              disabled={dayLocked}
            >
              <Button className="btn-ghost btn-responsive" disabled={dayLocked}>DP ▾</Button>
            </Dropdown>
            <Dropdown menu={tpMenu} trigger={["click"]} open={tpOpen && !dayLocked} onOpenChange={setTpOpen} getPopupContainer={() => document.body} disabled={dayLocked}>
              <Button className="btn-ghost btn-responsive" disabled={dayLocked}>TP ▾</Button>
            </Dropdown>
            <Input
              className="pana-quick-row__amount"
              size="middle"
              value={panaAmount}
              onChange={(e) => setPanaAmount(e.target.value.replace(/\D/g, ""))}
              placeholder="Amount"
              aria-label="Amount for SP/DP/TP quick-insert"
              disabled={dayLocked}
            />
          </div>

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
          <Button type="primary" className="btn-responsive" onClick={handleSubmit} loading={loading} disabled={isBlocked || dayLocked}>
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
