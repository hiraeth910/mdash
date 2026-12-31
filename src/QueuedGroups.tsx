import React, { useCallback, useEffect, useState } from "react";
import { everyWhileVisible } from "./utils/whileVisible";
import { Button, Input, Popconfirm, Select, Table, message } from "antd";
import { apiClient } from "./utils/api";
import { useUserStore } from "./store/store";
import { searchProps } from "./utils/selectSearch";
import { gameTimes } from "./utils/queue";

interface Assignment {
  source_group: string;
  messages: number;
  gameid: number | null;
  groupid: number | null;
}

// Which game and group the messages of each source (WhatsApp) group go to.
export function useAssignments() {
  const { userId } = useUserStore();
  const [list, setList] = useState<Assignment[]>([]);
  const [games, setGames] = useState<{ gameid: number; gamename: string; gamedescription?: string }[]>([]);
  const [groups, setGroups] = useState<{ id: number; groupname: string }[]>([]);

  const reload = useCallback(async () => {
    const res = await apiClient.get<{ groups: Assignment[] }>("/queued-groups");
    setList(res.data.groups);
  }, []);

  useEffect(() => {
    const failed = () => message.error("Failed to load group assignments");
    reload().catch(failed);
    apiClient.get("/games").then((r) => setGames(r.data)).catch(failed);
    apiClient.get(`/user/groups/${userId}`).then((r) => setGroups(r.data)).catch(failed);
    return everyWhileVisible(() => reload().catch(() => undefined), 15000);
  }, [reload, userId]);

  // previous: the assignment being edited
  const save = async (source_group: string, gameid: number, groupid: number, previous?: { source_group: string; gameid: number }) => {
    try {
      await apiClient.put("/queued-groups", { source_group, gameid, groupid, replace: previous });
      await reload();
      message.success("Saved");
      return true;
    } catch (err) {
      message.error((err as { response?: { data?: { message?: string } } }).response?.data?.message || "Failed to save");
      return false;
    }
  };

  const remove = async (source_group: string, gameid: number) => {
    try {
      await apiClient.put("/queued-groups", { source_group, gameid, remove: true });
      await reload();
    } catch {
      message.error("Failed to remove");
    }
  };

  // takes a WhatsApp name off this user's list altogether
  const hide = async (source_group: string) => {
    try {
      await apiClient.put("/queued-groups", { source_group, hide: true });
      await reload();
      message.success("Removed");
    } catch {
      message.error("Failed to remove");
    }
  };

  // the same for several names; answers with the ones that failed
  const hideMany = async (names: string[]) => {
    const failed: string[] = [];
    for (const source_group of names) {
      try {
        await apiClient.put("/queued-groups", { source_group, hide: true });
      } catch {
        failed.push(source_group);
      }
    }
    await reload().catch(() => undefined);
    return failed;
  };

  return { list, games, groups, reload, save, remove, hide, hideMany };
}

// the WhatsApp groups whose name, game or group holds the typed text
export const matching = ({ list, games, groups }: ReturnType<typeof useAssignments>, search: string) => {
  const needle = search.trim().toLowerCase();
  return [...new Set(list.map((a) => a.source_group))]
    .map((source_group) => {
      const rows = list.filter((a) => a.source_group === source_group);
      return { source_group, rows, messages: rows[0].messages };
    })
    .filter(
      ({ source_group, rows }) =>
        !needle ||
        [
          source_group,
          ...rows.map((r) => games.find((g) => g.gameid === r.gameid)?.gamename ?? ""),
          ...rows.map((r) => groups.find((g) => g.id === r.groupid)?.groupname ?? ""),
        ].some((text) => text.toLowerCase().includes(needle))
    );
};

// games on one WhatsApp group must not overlap; a day starts at 1am
export const overlaps = (a?: string, b?: string) => {
  const span = (d?: string) => {
    const t = gameTimes(d);
    if (!t) return null;
    const at = (x: string) => (Number(x.split(":")[0]) * 60 + Number(x.split(":")[1]) + 1380) % 1440;
    return { open: at(t.open), close: at(t.close) };
  };
  const x = span(a);
  const y = span(b);
  return !x || !y || (x.open < y.close && y.open < x.close);
};

interface RowProps {
  row: Assignment;
  assignments: ReturnType<typeof useAssignments>;
  // the other games already on this WhatsApp group
  others: number[];
  // set on the blank row for another game: closes it
  onDone?: () => void;
}

const Row: React.FC<RowProps> = ({ row, assignments, others, onDone }) => {
  const [name, setName] = useState(row.source_group);
  const [gameid, setGameid] = useState(row.gameid);
  const [groupid, setGroupid] = useState(row.groupid);
  useEffect(() => {
    setGameid(row.gameid);
    setGroupid(row.groupid);
  }, [row.gameid, row.groupid]);

  const times = gameTimes(assignments.games.find((g) => g.gameid === gameid)?.gamedescription);
  const next = name.trim();
  const unchanged = next === row.source_group && gameid === row.gameid && groupid === row.groupid;
  const save = async () => {
    if (!gameid || !groupid) return;
    const ok = await assignments.save(next, gameid, groupid, row.gameid ? { source_group: row.source_group, gameid: row.gameid } : undefined);
    if (ok) onDone?.();
  };

  const taken = assignments.games.filter((g) => others.includes(g.gameid));
  const gameOptions = assignments.games.map((g) => {
    const clash = taken.some((t) => t.gameid === g.gameid || overlaps(t.gamedescription, g.gamedescription));
    return { value: g.gameid, label: `${g.gamename.trim()}${clash ? " (times overlap)" : ""}`, disabled: clash };
  });

  return (
    <div className="queued-assign">
      <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" disabled={!!onDone} style={{ width: 200 }} />
      <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Game" value={gameid} onChange={setGameid} style={{ minWidth: 180 }}
        options={gameOptions} />
      <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Group" value={groupid} onChange={setGroupid} style={{ minWidth: 180 }}
        options={assignments.groups.map((g) => ({ value: g.id, label: g.groupname }))} />
      <Button type="primary" disabled={!next || !gameid || !groupid || unchanged} onClick={save}>
        Save
      </Button>
      {row.gameid !== null && <Button onClick={() => assignments.remove(row.source_group, row.gameid as number)}>Remove</Button>}
      {onDone && <Button onClick={onDone}>Cancel</Button>}
      {row.gameid === null && !onDone && (
        <Popconfirm title={`Remove "${row.source_group}" from your list?`} okText="Remove" onConfirm={() => assignments.hide(row.source_group)}>
          <Button danger>Remove</Button>
        </Popconfirm>
      )}
      {times && (
        <span className="queued-times">
          {times.open} to {times.close}
        </span>
      )}
    </div>
  );
};

interface Props {
  assignments: ReturnType<typeof useAssignments>;
  search: string;
  // the ticked WhatsApp groups, for exporting or deleting
  selected: string[];
  onSelect: (names: string[]) => void;
}

const QueuedGroups: React.FC<Props> = ({ assignments, search, selected, onSelect }) => {
  const [name, setName] = useState("");
  const [gameid, setGameid] = useState<number | null>(null);
  const [groupid, setGroupid] = useState<number | null>(null);

  // names with a blank row open for another game
  const [adding, setAdding] = useState<string[]>([]);
  const needle = search.trim();
  const shown = matching(assignments, search);

  const add = async () => {
    const missing = [!name.trim() && "the group name", !gameid && "a game", !groupid && "a group"].filter(Boolean).join(", ");
    if (!gameid || !groupid || missing) {
      message.warning(`Enter ${missing} first`);
      return;
    }
    if (await assignments.save(name.trim(), gameid, groupid)) setName("");
  };

  return (
    <>
      <Table<(typeof shown)[number]>
        size="small"
        pagination={false}
        scroll={{ x: true }}
        rowKey="source_group"
        rowSelection={{ selectedRowKeys: selected, onChange: (keys) => onSelect(keys as string[]) }}
        dataSource={shown}
        locale={{ emptyText: needle ? "No group matches" : "No group names yet" }}
        columns={[
          {
            title: "Group name, games and groups",
            render: (_, { source_group, rows }) => {
              const games = rows.flatMap((r) => (r.gameid === null ? [] : [r.gameid]));
              const close = () => setAdding((a) => a.filter((n) => n !== source_group));
              return (
                <div className="queued-games">
                  {rows.map((r) => (
                    <Row key={r.gameid ?? "none"} row={r} assignments={assignments} others={games.filter((g) => g !== r.gameid)} />
                  ))}
                  {games.length > 0 &&
                    (adding.includes(source_group) ? (
                      <Row row={{ source_group, messages: 0, gameid: null, groupid: rows[0].groupid }} assignments={assignments} others={games} onDone={close} />
                    ) : (
                      <Button type="dashed" size="small" className="queued-games__add" onClick={() => setAdding((a) => [...a, source_group])}>
                        + Add another game
                      </Button>
                    ))}
                </div>
              );
            },
          },
          { title: "Messages", dataIndex: "messages", width: 90, align: "right" },
        ]}
      />
      <div className="queued-assign queued-assign--new">
        <Input value={name} onChange={(e) => setName(e.target.value)} onPressEnter={add} placeholder="WhatsApp group name" aria-label="New group name" style={{ width: 200 }} />
        <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Game" value={gameid} onChange={setGameid} style={{ minWidth: 180 }}
          options={assignments.games.map((g) => ({ value: g.gameid, label: g.gamename.trim() }))} />
        <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Group" value={groupid} onChange={setGroupid} style={{ minWidth: 180 }}
          options={assignments.groups.map((g) => ({ value: g.id, label: g.groupname }))} />
        <Button type="primary" onClick={add}>
          Add
        </Button>
      </div>
    </>
  );
};

export default QueuedGroups;
