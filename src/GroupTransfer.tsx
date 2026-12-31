import React, { useState } from "react";
import { Button, Input, Modal, message } from "antd";
import { apiClient } from "./utils/api";
import { Group } from "./models/group";
import "./QueuedMessages.css";

const KIND = "groups";

// Names and commission values only; ids belong to the account they came from.
interface Item {
  groupname: string;
  commission: number;
  nonpana_payable: number;
  pana_payable: number;
}
interface Checked extends Item {
  status: "new" | "same" | "error";
  note: string;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));

const readItems = (text: string): Item[] | null => {
  try {
    const data = JSON.parse(text.trim());
    if (data?.type !== KIND || !Array.isArray(data.items)) return null;
    return data.items.map((i: Partial<Item>) => ({
      groupname: String(i.groupname ?? "").trim(),
      commission: num(i.commission),
      nonpana_payable: num(i.nonpana_payable),
      pana_payable: num(i.pana_payable),
    }));
  } catch {
    return null;
  }
};

// Only names this account doesn't have yet are added; an existing group is never changed.
const check = (items: Item[], groups: Group[]): Checked[] => {
  const key = (name: string) => name.trim().toLowerCase();
  const have = new Map(groups.map((g) => [key(g.groupname), g]));
  const listed = new Set<string>();
  return items.map((item) => {
    const row = (status: Checked["status"], note: string): Checked => ({ ...item, status, note });
    if (!item.groupname) return row("error", "No group name");
    if (!(item.commission >= 0 && item.commission < 100)) return row("error", "Commission must be from 0 to below 100");
    if (!Number.isFinite(item.nonpana_payable) || !Number.isFinite(item.pana_payable)) return row("error", "Payable value missing");
    const old = have.get(key(item.groupname));
    if (old) {
      const equal =
        num(old.commission) === item.commission &&
        num(old.nonpana_payable) === item.nonpana_payable &&
        num(old.pana_payable) === item.pana_payable;
      return row("same", equal ? "Already there" : "Already there with other values, not changed");
    }
    if (listed.has(key(item.groupname))) return row("error", "Listed twice");
    listed.add(key(item.groupname));
    return row("new", "New");
  });
};

interface Props {
  groups: Group[];
  onImported: () => Promise<void> | void;
}

const GroupTransfer: React.FC<Props> = ({ groups, onImported }) => {
  const [mode, setMode] = useState<"export" | "import" | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);

  const open = (next: "export" | "import") => {
    const items = groups.map(({ groupname, commission, nonpana_payable, pana_payable }) => ({
      groupname,
      commission,
      nonpana_payable,
      pana_payable,
    }));
    setText(next === "export" ? JSON.stringify({ type: KIND, items }, null, 1) : "");
    setFailed([]);
    setMode(next);
  };

  const items = mode === "import" ? readItems(text) : null;
  const rows = items ? check(items, groups) : [];
  const usable = rows.filter((r) => r.status === "new");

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
    for (const { groupname, commission, nonpana_payable, pana_payable } of usable) {
      try {
        const res = await apiClient.post<{ data: { message?: string }[] }>("/groups", {
          groupname,
          commission,
          nonpana_payable,
          pana_payable,
        });
        if (res.data.data[0]?.message === "Group already exists") errors.push(`${groupname}: already exists`);
      } catch (err) {
        const why = (err as { response?: { data?: { message?: string } } }).response?.data?.message || "Failed to save";
        errors.push(`${groupname}: ${why}`);
      }
    }
    await onImported();
    setFailed(errors);
    setSaving(false);
    if (usable.length > errors.length) message.success(`Added ${usable.length - errors.length}`);
    if (errors.length === 0) setMode(null);
  };

  const footer =
    mode === "export" ? (
      <Button type="primary" onClick={copy}>
        Copy
      </Button>
    ) : usable.length > 0 ? (
      <Button type="primary" loading={saving} onClick={save}>
        Add {usable.length}
      </Button>
    ) : null;

  return (
    <>
      <Button onClick={() => open("export")} disabled={groups.length === 0}>
        Export
      </Button>
      <Button onClick={() => open("import")}>Import</Button>
      <Modal
        title={<span style={{ color: "var(--color-heading)" }}>{mode === "export" ? "Export groups" : "Import groups"}</span>}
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
          {mode === "import" && text.trim() && !items && <div className="queued-card__issue">This is not an exported list of groups.</div>}
          {rows.map((r, n) => (
            <div key={n} className="queued-transfer__row">
              <strong className={`queued-transfer__note queued-transfer__note--${r.status}`}>{r.note}</strong>
              <span>
                {r.groupname} — {r.commission} / {r.nonpana_payable} / {r.pana_payable}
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

export default GroupTransfer;
