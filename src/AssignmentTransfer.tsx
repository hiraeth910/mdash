import React, { useState } from "react";
import { Button, Input, Modal, message } from "antd";
import { apiClient } from "./utils/api";
import { overlaps, type useAssignments } from "./QueuedGroups";

const KIND = "group-assignments";

// Shared as names only; each login finds its own game and group of that name.
interface Item {
  source_group: string;
  game: string;
  group: string;
}
interface Checked extends Item {
  gameid?: number;
  groupid?: number;
  status: "new" | "change" | "same" | "error";
  note: string;
}

type Assignments = ReturnType<typeof useAssignments>;

const readItems = (text: string): Item[] | null => {
  try {
    const data = JSON.parse(text.trim());
    if (data?.type !== KIND || !Array.isArray(data.items)) return null;
    return data.items.map((i: Partial<Item>) => ({
      source_group: String(i.source_group ?? "").trim(),
      game: String(i.game ?? "").trim(),
      group: String(i.group ?? "").trim(),
    }));
  } catch {
    return null;
  }
};

// Which pasted lines this login can use: it must have the group, and the game must not overlap
// another on the same WhatsApp group. The server checks the same again on saving.
const check = (items: Item[], { list, games, groups }: Assignments): Checked[] => {
  const taken = list.filter((a) => a.gameid !== null).map((a) => ({ source_group: a.source_group, gameid: a.gameid as number, groupid: a.groupid }));
  return items.map((item) => {
    const bad = (note: string): Checked => ({ ...item, status: "error", note });
    const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.toLowerCase();
    const game = games.find((g) => sameName(g.gamename, item.game));
    const group = groups.find((g) => sameName(g.groupname, item.group));
    if (!item.source_group) return bad("No WhatsApp group name");
    if (!group) return bad(`Group "${item.group}" is not assigned to you`);
    if (!game) return bad(`Game "${item.game}" not found`);
    const named = { ...item, gameid: game.gameid, groupid: group.id };
    const same = taken.find((t) => t.source_group === item.source_group && t.gameid === game.gameid);
    if (same) {
      if (same.groupid === group.id) return { ...named, status: "same", note: "Already set" };
      same.groupid = group.id;
      return { ...named, status: "change", note: "Changes the group" };
    }
    const clash = taken.find(
      (t) => t.source_group === item.source_group && overlaps(games.find((g) => g.gameid === t.gameid)?.gamedescription, game.gamedescription)
    );
    if (clash) return bad(`Times overlap with ${games.find((g) => g.gameid === clash.gameid)?.gamename.trim() ?? "another game"}`);
    taken.push({ source_group: item.source_group, gameid: game.gameid, groupid: group.id });
    return { ...named, status: "new", note: "New" };
  });
};

// selected: the ticked WhatsApp groups; with none ticked the export holds them all
const AssignmentTransfer: React.FC<{ assignments: Assignments; selected: string[] }> = ({ assignments, selected }) => {
  const [mode, setMode] = useState<"export" | "import" | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);

  const exportable = assignments.list.filter((a) => a.gameid !== null && (!selected.length || selected.includes(a.source_group)));

  const open = (next: "export" | "import") => {
    const items = exportable
      .map((a) => ({
        source_group: a.source_group,
        game: assignments.games.find((g) => g.gameid === a.gameid)?.gamename.trim() ?? "",
        group: assignments.groups.find((g) => g.id === a.groupid)?.groupname ?? "",
      }));
    setText(next === "export" ? JSON.stringify({ type: KIND, items }, null, 1) : "");
    setFailed([]);
    setMode(next);
  };

  const items = mode === "import" ? readItems(text) : null;
  const rows = items ? check(items, assignments) : [];
  const usable = rows.filter((r) => r.status === "new" || r.status === "change");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      message.success("Copied");
    } catch {
      message.warning("Could not copy. Select the text and copy it yourself.");
    }
  };

  const save = async () => {
    setSaving(true);
    const errors: string[] = [];
    for (const r of usable) {
      try {
        await apiClient.put("/queued-groups", { source_group: r.source_group, gameid: r.gameid, groupid: r.groupid });
      } catch (err) {
        const why = (err as { response?: { data?: { message?: string } } }).response?.data?.message || "Failed to save";
        errors.push(`${r.source_group} / ${r.game}: ${why}`);
      }
    }
    await assignments.reload().catch(() => undefined);
    setFailed(errors);
    setSaving(false);
    if (usable.length > errors.length) message.success(`Saved ${usable.length - errors.length}`);
    if (errors.length === 0) setMode(null);
  };

  const footer =
    mode === "export" ? (
      <Button type="primary" onClick={copy}>
        Copy
      </Button>
    ) : usable.length > 0 ? (
      <Button type="primary" loading={saving} onClick={save}>
        Save {usable.length}
      </Button>
    ) : null;

  return (
    <>
      <Button onClick={() => open("export")} disabled={!exportable.length}>
        {selected.length ? `Export ${new Set(exportable.map((a) => a.source_group)).size}` : "Export"}
      </Button>
      <Button onClick={() => open("import")}>Import</Button>
      <Modal
        title={<span style={{ color: "var(--color-heading)" }}>{mode === "export" ? "Export assignments" : "Import assignments"}</span>}
        open={mode !== null}
        onCancel={() => setMode(null)}
        footer={footer}
        destroyOnClose
      >
        <div className="queued-transfer">
          <Input.TextArea
            value={text}
            readOnly={mode === "export"}
            onChange={(e) => {
              setText(e.target.value);
              setFailed([]);
            }}
            onFocus={(e) => mode === "export" && e.target.select()}
            placeholder="Paste the exported text here"
            rows={8}
          />
          {mode === "import" && text.trim() && !items && <div className="queued-card__issue">This is not an exported list of assignments.</div>}
          {rows.map((r, n) => (
            <div key={n} className="queued-transfer__row">
              <strong className={`queued-transfer__note queued-transfer__note--${r.status}`}>{r.note}</strong>
              <span>
                {r.source_group} → {r.game} / {r.group}
              </span>
            </div>
          ))}
          {failed.map((f) => (
            <div key={f} className="queued-card__issue">
              {f}
            </div>
          ))}
        </div>
      </Modal>
    </>
  );
};

export default AssignmentTransfer;
