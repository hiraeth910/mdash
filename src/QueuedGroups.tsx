import React, { useCallback, useEffect, useState } from "react";
import { Button, Input, Select, Table, message } from "antd";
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
    const timer = window.setInterval(() => reload().catch(() => undefined), 15000);
    return () => window.clearInterval(timer);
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

  return { list, games, groups, save, remove };
}

const Row: React.FC<{ row: Assignment; assignments: ReturnType<typeof useAssignments> }> = ({ row, assignments }) => {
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
    await assignments.save(next, gameid, groupid, row.gameid ? { source_group: row.source_group, gameid: row.gameid } : undefined);
  };

  return (
    <div className="queued-assign">
      <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" style={{ width: 200 }} />
      <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Game" value={gameid} onChange={setGameid} style={{ minWidth: 180 }}
        options={assignments.games.map((g) => ({ value: g.gameid, label: g.gamename.trim() }))} />
      <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Group" value={groupid} onChange={setGroupid} style={{ minWidth: 180 }}
        options={assignments.groups.map((g) => ({ value: g.id, label: g.groupname }))} />
      <Button type="primary" disabled={!next || !gameid || !groupid || unchanged} onClick={save}>
        Save
      </Button>
      {row.gameid !== null && <Button onClick={() => assignments.remove(row.source_group, row.gameid as number)}>Remove</Button>}
      {times && (
        <span className="queued-times">
          {times.open} to {times.close}
        </span>
      )}
    </div>
  );
};

const QueuedGroups: React.FC<{ assignments: ReturnType<typeof useAssignments> }> = ({ assignments }) => {
  const [name, setName] = useState("");
  const [gameid, setGameid] = useState<number | null>(null);
  const [groupid, setGroupid] = useState<number | null>(null);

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
      <Table<Assignment>
        size="small"
        pagination={false}
        scroll={{ x: true }}
        rowKey={(row) => `${row.source_group}|${row.gameid}`}
        dataSource={assignments.list}
        locale={{ emptyText: "No group names yet" }}
        columns={[
          { title: "Group name, game and group", render: (_, row) => <Row row={row} assignments={assignments} /> },
          { title: "Messages", dataIndex: "messages", width: 90, align: "right" },
        ]}
      />
    </>
  );
};

export default QueuedGroups;
