// The bet-list parser shared by Insert History and Queued Messages.
export interface NumberEntry {
  number: string;
  type: string;
  amount: number;
  typeid?: number;
}

export interface LineIssue {
  line: number;
  raw: string;
  reason: string;
}

export interface ParseResult {
  grouped: { [key: number]: NumberEntry[] };
  invalids: LineIssue[];
  ambigs: LineIssue[];
  filleds: { line: number; raw: string }[];
}

export interface BetType {
  typeid: number;
  typename: string;
}

// Chat-export timestamp prefixes (WhatsApp desktop and mobile).
export const HEADER_RE =
  /^\s*(?:\[\s*\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APMapm]{2})?\s*\]|\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[APMapm]{2})?\s*-)\s*[^:]*:\s*/;

export function mappingFor(length: number, typ: string, types: BetType[]) {
    if (typ === "Open") {
      if (length === 1) return types.find((t) => t.typename === "open") || { typeid: 1, typename: "open" };
      if (length === 2) return types.find((t) => t.typename === "jodi") || { typeid: 2, typename: "jodi" };
      if (length === 3) return types.find((t) => t.typename === "open pana") || { typeid: 3, typename: "open pana" };
    } else {
      if (length === 1) return types.find((t) => t.typename === "close") || { typeid: 4, typename: "close" };
      if (length === 3) return types.find((t) => t.typename === "close pana") || { typeid: 5, typename: "close pana" };
    }
    return null;
  }

// put after each queued message in its box; only a divider for the eye
export const MESSAGE_END = "-".repeat(20);
const MESSAGE_END_RE = new RegExp(`^[ \\t]*${MESSAGE_END}[ \\t]*$`, "gm");

export function parseBets(input: string, options: { typ: string; types: BetType[]; cutPercent?: number }): ParseResult {
  const { typ, types } = options;
  // picture markers ("====== image-3 ======") are only dividers, their number is not a bet
  input = input.replace(/^[ \t]*=+[ \t]*image(-\d+)?[ \t]*=+[ \t]*$/gim, "======");
  // blanked rather than read as a dashed line, which would turn a lone number under it into a heading
  input = input.replace(MESSAGE_END_RE, "");
  const getMapping = (length: number) => mappingFor(length, typ, types);

  const isValidNumber = (num: string) => {
    if (!/^\d+$/.test(num) || num.length > 3) return false;
    if (num.length === 2 && typ !== "Open") return false;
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
  const validateAndGroupNumbers = (input: string): ParseResult => {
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
    const cutPct = options.cutPercent ?? 0;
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

    return { grouped: validNumbers, invalids, ambigs, filleds };
  };

  return validateAndGroupNumbers(input);
}
