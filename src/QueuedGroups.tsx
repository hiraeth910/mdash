import React, { useCallback, useEffect, useState } from "react";
import { Button, Input, Select, Table, message } from "antd";
import { apiClient } from "./utils/api";
import { useUserStore } from "./store/store";
import { searchProps } from "./utils/selectSearch";

interface Assignment {
  source_group: string;
  messages: number;
  gameid: number | null;
  groupid: number | null;
  typ?: "Open" | "Close";
}

// Which game and group the messages of each source (WhatsApp) group go to.
export function useAssignments() {
  const { userId } = useUserStore();
  const [list, setList] = useState<Assignment[]>([]);
  const [games, setGames] = useState<{ gameid: number; gamename: string }[]>([]);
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

  // "Game / Group" a message will be added to, or null when it still needs assigning.
  const target = useCallback(
    (source: string | null) => {
      const found = source ? list.find((a) => a.source_group === source) : undefined;
      if (source && !found?.gameid) return null;
      const game = games.find((g) => g.gameid === (found?.gameid ?? 26));
      const group = found ? groups.find((g) => g.id === found.groupid) : groups[0];
      return game && group ? `${game.gamename.trim()} / ${group.groupname}` : null;
    },
    [list, games, groups]
  );

  // previous: the name being replaced, when the group name itself was edited
  const save = async (source_group: string, gameid: number | null, groupid: number | null, typ: "Open" | "Close" = "Open", previous?: string) => {
    try {
      await apiClient.put("/queued-groups", { source_group, gameid, groupid, typ });
      if (previous && previous !== source_group) await apiClient.put("/queued-groups", { source_group: previous, gameid: null, groupid: null });
      await reload();
      message.success("Saved");
    } catch {
      message.error("Failed to save");
    }
  };

  const typOf = useCallback((source: string | null) => (source ? list.find((a) => a.source_group === source)?.typ : undefined), [list]);

  return { list, games, groups, target, typOf, save };
}

const Row: React.FC<{ row: Assignment; assignments: ReturnType<typeof useAssignments>; onRemove: (name: string) => void }> = ({ row, assignments, onRemove }) => {
  const [name, setName] = useState(row.source_group);
  const [gameid, setGameid] = useState(row.gameid);
  const [groupid, setGroupid] = useState(row.groupid);
  useEffect(() => {
    setGameid(row.gameid);
    setGroupid(row.groupid);
  }, [row.gameid, row.groupid]);

  const [typ, setTyp] = useState(row.typ ?? "Open");
  useEffect(() => setTyp(row.typ ?? "Open"), [row.typ]);

  const next = name.trim();
  const unchanged = next === row.source_group && gameid === row.gameid && groupid === row.groupid && typ === (row.typ ?? "Open");
  const save = async () => {
    if (!gameid || !groupid) return;
    await assignments.save(next, gameid, groupid, typ, row.gameid ? row.source_group : undefined);
    if (next !== row.source_group) onRemove(row.source_group);
  };

  return (
    <div className="queued-assign">
      <Input value={name} onChange={(e) => setName(e.target.value)} aria-label="Group name" style={{ width: 200 }} />
      <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Game" value={gameid} onChange={setGameid} style={{ minWidth: 180 }}
        options={assignments.games.map((g) => ({ value: g.gameid, label: g.gamename.trim() }))} />
      <Select {...searchProps} showSearch optionFilterProp="label" placeholder="Group" value={groupid} onChange={setGroupid} style={{ minWidth: 180 }}
        options={assignments.groups.map((g) => ({ value: g.id, label: g.groupname }))} />
      <Select value={typ} onChange={setTyp} style={{ width: 90 }} options={[{ value: "Open", label: "Open" }, { value: "Close", label: "Close" }]} />
      <Button type="primary" disabled={!next || !gameid || !groupid || unchanged} onClick={save}>
        Save
      </Button>
      {row.gameid && <Button onClick={() => assignments.save(row.source_group, null, null)}>Clear</Button>}
    </div>
  );
};

const QueuedGroups: React.FC<{ assignments: ReturnType<typeof useAssignments> }> = ({ assignments }) => {
  const [name, setName] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const extra = added
    .filter((n) => !assignments.list.some((a) => a.source_group === n))
    .map((n) => ({ source_group: n, messages: 0, gameid: null, groupid: null }));

  return (
    <>
      <Input.Search
        placeholder="Add a group name before its first message"
        enterButton="Add"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onSearch={(v) => {
          if (v.trim()) setAdded((a) => [...new Set([...a, v.trim()])]);
          setName("");
        }}
        style={{ maxWidth: 420, marginBottom: 12 }}
      />
      <Table<Assignment>
        size="small"
        pagination={false}
        scroll={{ x: true }}
        rowKey="source_group"
        dataSource={[...assignments.list, ...extra]}
        locale={{ emptyText: "No group names yet" }}
        columns={[
          { title: "Group name, game and group", render: (_, row) => <Row row={row} assignments={assignments} onRemove={(n) => setAdded((a) => a.filter((x) => x !== n))} /> },
          { title: "Messages", dataIndex: "messages", width: 90, align: "right" },
        ]}
      />
    </>
  );
};

export default QueuedGroups;
