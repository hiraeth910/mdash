import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { urlParam, useUrlChoice, useUrlDate, useUrlState, useUrlSync } from "./utils/urlState";
import QuickDates from "./components/QuickDates";
import { useQueueAccess } from "./utils/useQueueAccess";
import FindNav from "./components/FindNav";
import { Table, Button, Modal, Input, Select, message, Spin, DatePicker, Checkbox, Grid, Segmented, type GetRef } from "antd";
import { EditOutlined, DeleteOutlined } from "@ant-design/icons";
import { Link, useParams } from "react-router-dom";
import dayjs from "dayjs";
import { useUserStore } from "./store/store";
import { apiClient } from "./utils/api";
import { getGames } from "./utils/gamesCache";
import { IGroup } from "./userGames";
import { IGame } from "./games";
import { checkAuthAndHandleLogout } from "./authcheck";
import { useDragSelect } from "./utils/useDragSelect";
import "./datatable.css";
import { searchProps } from "./utils/selectSearch";

interface HistoryRecord {
  history_id: number;
  history_created_at: string;
  history_modified_at?: string | null;
  history_number: string;
  history_game_id: number;
  history_game_name: string;
  history_type_id: number;
  history_type_name: string;
  history_amount: number;
  history_user_id: number;
  history_date: string;
  history_group:number;
  history_groupname:string;
}

interface Game {
  gameid: number;
  gamename: string;
}

interface Err {
  number?: string;
  amount?: string;
  game?: string;
  type?: string;
}

const TABLE_TYPES = [
  { key: "open", typeId: 4, title: "Open" },
  { key: "openPana", typeId: 3, title: "Open Pana" },
  { key: "jodi", typeId: 2, title: "Jodi" },
  { key: "close", typeId: 7, title: "Close" },
  { key: "closePana", typeId: 9, title: "Close Pana" },
];
type TableRef = GetRef<typeof Table>;

const HistoryTable: React.FC = () => {
  const queueAccess = useQueueAccess();
  const { userId } = useUserStore();
  const { gameId, gamename } = useParams<{ gameId: string; gamename: string }>();
  const [loading, setLoading] = useState(false);
  const [historyData, setHistoryData] = useState<HistoryRecord[]>([]);
  const [types, setTypes] = useState<{ value: number; label: string }[]>([]);
  const [editingRecord, setEditingRecord] = useState<HistoryRecord | null>(null);
  const [originalRecord, setOriginalRecord] = useState<HistoryRecord | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalErrors, setModalErrors] = useState<Err>({});
  const [isDirty, setIsDirty] = useState(false);
  const [selectedDate, setSelectedDate] = useUrlDate("date");
  const [userGroups, setUserGroups] = useState<IGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<IGroup | null>(null);
  const [searchNumber, setSearchNumber] = useUrlState<string>("number", "");
  const [searchAmount, setSearchAmount] = useUrlState<string>("amount", "");
  // one list in time order, or a table per type; remembered on this browser
  const [view, setView] = useState<"type" | "undivided">(() =>
    (urlParam("view") ?? localStorage.getItem("history-view")) === "undivided" ? "undivided" : "type"
  );
  useUrlSync({ view: view === "undivided" ? view : null });
  const undivided = view === "undivided";
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [games, setGames] = useState<IGame[]>([]);
  const [selectedGame, setSelectedGame] = useState<IGame | null>(null);

  // Press and drag across rows to select/clear a run of records.
  const { isDragging, getDragHandleProps } = useDragSelect({
    isSelected: (id) => selectedIds.includes(id),
    setSelected: (id, selected) =>
      setSelectedIds((prev) =>
        selected ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)
      ),
  });

  // The whole row is the drag surface (not just the checkbox), but a press
  // that starts on Edit/Delete must still act as a normal button click.
  const getRowDragProps = (id: number) => {
    const base = getDragHandleProps(id);
    return {
      ...base,
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if ((event.target as HTMLElement).closest("button, .ant-btn")) return;
        base.onPointerDown(event);
      },
    };
  };

  // searching never hides entries: it marks the matches and counts them
  const searching = searchNumber !== "" || searchAmount !== "";
  const isHit = useCallback(
    (record: HistoryRecord) =>
      (searchNumber !== "" || searchAmount !== "") &&
      record.history_number.toLowerCase().includes(searchNumber.toLowerCase()) &&
      (!searchAmount || record.history_amount === Number(searchAmount)),
    [searchNumber, searchAmount]
  );
  const hits = useMemo(() => historyData.filter(isHit), [historyData, isHit]);
  // what "select all" picks: the matches while searching, otherwise everything
  const displayedRecords = searching ? hits : historyData;
  // the order by time, set from the Created At header; null is the order the server gave
  const [timeOrder, setTimeOrder] = useState<"ascend" | "descend" | null>(null);
  const tables = useRef<Record<string, TableRef | null>>({});
  const order = timeOrder ?? (view === "undivided" ? "descend" : null);
  // one table per type, or one for everything, each in the chosen time order
  const sections = useMemo(() => {
    const parts = view === "undivided" ? [{ key: "all", typeId: 0, title: "All entries" }] : TABLE_TYPES;
    const at = (r: HistoryRecord) => dayjs(r.history_created_at).valueOf();
    return parts.map((part) => {
      const rows = historyData.filter((r) => part.typeId === 0 || r.history_type_id === part.typeId);
      // entries saved together keep their order by id
      if (order) rows.sort((a, b) => (order === "ascend" ? 1 : -1) * (at(a) - at(b) || a.history_id - b.history_id));
      return { ...part, rows };
    });
  }, [historyData, view, order]);

  // every match in the order the tables show them; the arrows step through these
  const matches = useMemo(
    () => sections.flatMap(({ key, rows }) => rows.flatMap((r, index) => (isHit(r) ? [{ key, index, id: r.history_id }] : []))),
    [sections, isHit]
  );
  const [cursor, setCursor] = useState(0);
  useEffect(() => setCursor(0), [searchNumber, searchAmount, view, timeOrder]);
  const at = matches.length ? Math.min(cursor, matches.length - 1) : 0;
  const current = matches[at];
  const step = (by: 1 | -1) => matches.length && setCursor((at + by + matches.length) % matches.length);

  // bring the current match into view: the page to its table, the table to its row
  useEffect(() => {
    if (!current) return;
    const table = tables.current[current.key];
    // a couple of rows above it, so the match is not at the very edge
    table?.scrollTo({ index: current.index, align: "top", offset: 96 } as Parameters<TableRef["scrollTo"]>[0]);
    const box = table?.nativeElement.closest(".table-container") ?? document.querySelector(".data-page .mobile-card.search-current");
    box?.scrollIntoView({ block: table ? "nearest" : "center" });
  }, [current?.id, matches]);

  // Fetch history records
  const fetchHistory = async () => {
    setLoading(true);
    try {
      const response = await apiClient.post("/history-by-uid", {
        uid: userId,
        game: selectedGame?.gameid,
        date: selectedDate,
        gid:selectedGroup?.id||-1
      });
      setHistoryData(response.data);
    } catch {
      message.error("Failed to fetch history");
    } finally {
      setLoading(false);
    }
  };
  
  useEffect(() => {
    if (games.length > 0 && gameId) {
      const initialGame = games.find(
        (game) => game.gameid.toString() === gameId
      );
      if (initialGame) {
        setSelectedGame(initialGame);
      }
    }
  }, [games, gameId]);
  useUrlChoice("game", games, (g) => g.gameid, selectedGame, setSelectedGame);
  useUrlChoice("group", userGroups, (g) => g.id, selectedGroup, setSelectedGroup);
  
  const fetchGamesAndGroups = async () => {
    try {
      const stillLoggedIn = await checkAuthAndHandleLogout();
  if (!stillLoggedIn) return;
      
      const groupsResponse = await apiClient.get(`/user/groups/${userId}`);
      setUserGroups(groupsResponse.data);
      console.log(groupsResponse.data)
    } catch (error) {
      console.error("Error fetching data:", error);
         message.error("Failed to load data");
        }
      };
      const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
  if (e.target.checked) {
    // Select all history_id values from filteredData
    const allIds = displayedRecords.map((record) => record.history_id);
    setSelectedIds(allIds);
  } else {
    // Clear selection
    setSelectedIds([]);
  }
};
      useEffect(() => {
        if(selectedDate&&selectedGame&&selectedGroup){

          fetchHistory();
        }
      }, [selectedDate,selectedGroup,selectedGame]);
      
      // new: fetch & sort games by first two digits (from gamedescription or gamename)
const extractSortKey = (g: IGame) => {
  const desc = (g as any).gamedescription || "";
  const m = String(desc).trim().match(/^(\d{1,2})/);
  if (m) return Number(m[1]);
  const m2 = String(g.gamename || "").trim().match(/^(\d{1,2})/);
  return m2 ? Number(m2[1]) : Number.MAX_SAFE_INTEGER; // moves non-digit entries to the end
};

const fetchGames = async () => {
  try {
    const stillLoggedIn = await checkAuthAndHandleLogout();
    if (!stillLoggedIn) return;
    const gamesResp: IGame[] = await getGames();
    const sorted = gamesResp.slice().sort((a, b) => extractSortKey(a) - extractSortKey(b));
    setGames(sorted);
  } catch {
    message.error("Failed to fetch games");
  }
};

  
  // Fetch types for dropdown
  const fetchTypes = async () => {
    try {
      const stillLoggedIn = await checkAuthAndHandleLogout();
  if (!stillLoggedIn) return;
      const response = await apiClient.get("/types");
      setTypes(response.data.map((type: Game) => ({ value: type.gameid, label: type.gamename })));
    } catch {
      message.error("Failed to fetch types");
    }
  };
  // deletes the given entries in bulk; `what` names them in the question
  const deleteEntries = (ids: number[], what: string) => {
    if (!ids.length || !selectedGame) return;
    Modal.confirm({
      title: `Delete ${ids.length} ${what}?`,
      content: "This action cannot be undone.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          setLoading(true);
          const res = await apiClient.post("/history/delete-many", { uid: userId, gameid: selectedGame.gameid, date: selectedDate, ids });
          message.success(`Deleted ${res.data?.deleted ?? ids.length} entries`);
          const gone = new Set(ids);
          setSelectedIds((prev) => prev.filter((id) => !gone.has(id)));
          fetchHistory();
        } catch {
          message.error("Failed to delete the selected entries");
        } finally {
          setLoading(false);
        }
      },
    });
  };
  const handleDeleteSelected = () => deleteEntries(selectedIds, "selected entries");

  // "Select all" and "Delete selected" for one table, beside its total. While searching, select all
  // takes only that table's matches.
  const tableTools = (title: string, rows: HistoryRecord[]) => {
    const pickable = (searching ? rows.filter(isHit) : rows).map((r) => r.history_id);
    const chosen = new Set(selectedIds);
    const mine = rows.filter((r) => chosen.has(r.history_id)).map((r) => r.history_id);
    const all = pickable.length > 0 && pickable.every((id) => chosen.has(id));
    return (
      <span className="table-tools">
        <Checkbox
          checked={all}
          indeterminate={!all && mine.length > 0}
          disabled={!pickable.length}
          onChange={(e) =>
            setSelectedIds((prev) => {
              const here = new Set(e.target.checked ? pickable : rows.map((r) => r.history_id));
              const others = prev.filter((id) => !here.has(id));
              return e.target.checked ? [...others, ...here] : others;
            })
          }
        >
          {searching ? "Select found" : "Select all"}
        </Checkbox>
        <Button size="small" danger disabled={!mine.length} onClick={() => deleteEntries(mine, `${title} entries`)}>
          Delete selected{mine.length ? ` (${mine.length})` : ""}
        </Button>
      </span>
    );
  };

  // Deletes every record matching the current filters in one backend call, instead of selecting
  // and deleting them one by one — "Delete Selected" sends one id per row and times out well
  // before a game/group/date with several thousand bets (a slow day, a backlog that built up).
  const handleNukeAll = () => {
    if (!selectedGame) {
      message.warning("Select a game first.");
      return;
    }
    const scopeLabel = `${selectedGame.gamename} on ${selectedDate}${
      selectedGroup ? ` in group "${selectedGroup.groupname}"` : " across every group"
    }`;
    Modal.confirm({
      title: "Delete everything for this selection?",
      content: `This permanently deletes every history record for ${scopeLabel} (currently showing ${historyData.length} record${historyData.length === 1 ? "" : "s"}). This cannot be undone.`,
      okText: "Continue",
      okButtonProps: { danger: true },
      onOk: () => {
        Modal.confirm({
          title: "Final confirmation",
          content: "This is the second and last confirmation. There is no way to recover these records afterward. Delete everything?",
          okText: "Yes, delete everything",
          okButtonProps: { danger: true },
          onOk: async () => {
            try {
              setLoading(true);
              const res = await apiClient.post("/history/nuke", {
                uid: userId,
                gameid: selectedGame.gameid,
                date: selectedDate,
                groupid: selectedGroup?.id ?? -1,
              });
              const deleted = res.data?.deleted;
              message.success(`Deleted ${typeof deleted === "number" ? deleted : "all matching"} records`);
              setSelectedIds([]);
              fetchHistory();
            } catch {
              message.error("Failed to delete");
            } finally {
              setLoading(false);
            }
          },
        });
      },
    });
  };

  useEffect(() => {
    fetchGamesAndGroups();
    fetchGames();
    fetchTypes();
  }, []);
  

  const screens = Grid.useBreakpoint();
  const isMobile = !screens.md;
const formatNumber = (value: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(Number(value) || 0);
  // Transform the raw history data so that the amount appears in its corresponding column:
  // Mapping: 2 => Jodi, 3 => Open Pana, 4 => Open, 7 => Close, 9 => Close Pana.
  const typeName = (id: number) => TABLE_TYPES.find((t) => t.typeId === id)?.title ?? String(id);
  const filteredTables = sections.map(({ key, title, rows: filteredData }) => {
// skip entirely when there are no rows for this type
if (filteredData.length === 0) return null;

    if (isMobile) {
      return (
        <div key={key} style={{ marginBottom: "20px" }}>
          <h3 style={{ textAlign: "center", marginBottom: "0.5rem", color: "var(--color-heading)" }}>{title}</h3>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "0.75rem" }}>{tableTools(title, filteredData)}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {filteredData.map((record) => (
              <div
                key={record.history_id}
                style={{ position: "relative" }}
                {...getRowDragProps(record.history_id)}
                className={`mobile-card select-cell${
                  selectedIds.includes(record.history_id) ? " mobile-card--selected" : ""
                }${isHit(record) ? " search-hit" : ""}${record.history_id === current?.id ? " search-current" : ""}`}
              >
                {undivided && (
                  <div className="mobile-card__row">
                    <span className="mobile-card__label">Type</span>
                    <span className="mobile-card__value">{typeName(record.history_type_id)}</span>
                  </div>
                )}
                <div className="mobile-card__row">
                  <span className="mobile-card__label">Number</span>
                  <span className="mobile-card__value">{record.history_number}</span>
                </div>
                <div className="mobile-card__row">
                  <span className="mobile-card__label">Amount</span>
                  <span className="mobile-card__value">{record.history_amount}</span>
                </div>
                <div className="mobile-card__row">
                  <span className="mobile-card__label">Created</span>
                  <span className="mobile-card__value">{dayjs(record.history_created_at).format("h:mm A")}</span>
                </div>
                <div className="mobile-card__row">
                  <span className="mobile-card__label">Modified</span>
                  <span className="mobile-card__value">
                    {record.history_modified_at ? dayjs(record.history_modified_at).format("h:mm A") : "N/A"}
                  </span>
                </div>
                <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
                  <Checkbox
                    checked={selectedIds.includes(record.history_id)}
                    onChange={(e) => handleCheckboxChange(record.history_id, e.target.checked)}
                  />
                  <Button
  type="primary"
  icon={<EditOutlined />}
  onClick={() => handleEdit(record)}
  style={{
    backgroundColor: '#1677ff',
    borderColor: '#1677ff',
    color: '#fff',
    marginLeft: 8,
  }}
>
  Edit
</Button>

<Button
  type="primary"
  danger
  icon={<DeleteOutlined />}
  onClick={() => handleDelete(record.history_id)}
  style={{
    backgroundColor: '#ff4d4f',
    borderColor: '#ff4d4f',
    color: '#fff',
    marginLeft: 8,
  }}
>
  Delete
</Button>

                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    const totalForType = filteredData.reduce((s, r) => s + Number(r.history_amount || 0), 0);

return (
  <div className="table-container" key={key}>
    <h3>
      <span>{title}</span>
      {tableTools(title, filteredData)}
      <span className="table-total">Total: {formatNumber(totalForType)}</span>
    </h3>

    {/* keep an inner fixed-height scroll area like datatables.tsx */}
    <div>
      <Table
        virtual
        ref={(el) => {
          tables.current[key] = el;
        }}
        scroll={{ x: undivided ? 850 : 720, y: undivided ? Math.round(window.innerHeight * 0.6) : 300 }}
        onChange={(_, __, sorter) => setTimeOrder(Array.isArray(sorter) || !sorter.order ? "ascend" : sorter.order)}
        dataSource={filteredData}
        rowKey="history_id"
        size="small"
        bordered
        pagination={false}
        style={{ width: "100%", marginBottom: "0" }}
        onRow={(record: HistoryRecord) => {
          const dragProps = getRowDragProps(record.history_id);
          return {
            ...dragProps,
            className: `${dragProps.className}${selectedIds.includes(record.history_id) ? " selected-row" : ""}${isHit(record) ? " search-hit" : ""}${record.history_id === current?.id ? " search-current" : ""}`,
          };
        }}
      >
        {undivided && <Table.Column width={130} title="Type" dataIndex="history_type_id" key="history_type_id" render={(id: number) => typeName(id)} />}
        <Table.Column width={110} title="Number" dataIndex="history_number" key="history_number" />
        <Table.Column width={110} title="Amount" dataIndex="history_amount" key="history_amount" />
        <Table.Column
          width={150}
          title="Created At"
          sorter
          sortOrder={order}
          sortDirections={["descend", "ascend", "descend"]}
          dataIndex="history_created_at"
          key="history_created_at"
          render={(date: string) => dayjs(date).format("h:mm A")}
        />
        <Table.Column
          width={150}
          title="Modified At"
          dataIndex="history_modified_at"
          key="history_modified_at"
          render={(date: string | null) => (date ? dayjs(date).format("h:mm A") : "N/A")}
        />
        <Table.Column
          width={200}
          title="Actions"
          key="actions"
          render={(_, record: HistoryRecord) => (
            <>
              <Checkbox
                checked={selectedIds.includes(record.history_id)}
                onChange={(e) => handleCheckboxChange(record.history_id, e.target.checked)}
              />
              <Button icon={<EditOutlined />} style={{ color: "blue", marginLeft: 8 }} onClick={() => handleEdit(record)} />
              <Button icon={<DeleteOutlined />} danger onClick={() => handleDelete(record.history_id)} style={{ marginLeft: 8 }} />
            </>
          )}
        />
      </Table>
    </div>
  </div>
);
  });

  // Handle edit click - also store the original record to compare changes
  const handleEdit = (record: HistoryRecord) => {
    setEditingRecord({ ...record });
    setOriginalRecord({ ...record });
    setModalErrors({});
    setIsDirty(false);
    setIsModalOpen(true);
  };
const handleCheckboxChange = (id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      if (checked) {
        return [...prev, id];
      } else {
        return prev.filter((selectedId) => selectedId !== id);
      }
    });
  };
  // Handle delete click
  const handleDelete = async (id: number) => {
    try {
      await apiClient.post("/createorupdatedata", { data: [{ flag: "D", id: id }] });
      message.success("Record deleted successfully");
      fetchHistory();
    } catch {
      message.error("Failed to delete record");
    }
  };

  // Validate three-digit numbers based on priority
  const isValidThreeDigit = (digits: number[]) => {
    const priority = { 0: 10, 9: 9, 8: 8, 7: 7, 6: 6, 5: 5, 4: 4, 3: 3, 2: 2, 1: 1 };
    return digits.every((d, i, arr) => i === 0 || priority[arr[i - 1]] <= priority[d]);
  };

  // Filter type options based on the length of the number
  const getFilteredTypeOptions = () => {
    if (!editingRecord) return [];
    const numLen = editingRecord.history_number.length;
    return types.filter((type) => {
      const labelLower = type.label.toLowerCase();
      if (numLen === 1) {
        return ["open", "close"].includes(labelLower);
      } else if (numLen === 2) {
        return labelLower === "jodi";
      } else if (numLen === 3) {
        return ["open pana", "close pana"].includes(labelLower);
      }
      return false;
    });
  };

  // Handle change for modal fields and run validations
  const handleModalChange = (field: keyof HistoryRecord, value: string) => {
    if (!editingRecord) return;
    const newRecord = { ...editingRecord, [field]: value };
    setEditingRecord(newRecord);

    // Mark as dirty if changed from original
    if (originalRecord && newRecord[field] !== originalRecord[field]) {
      setIsDirty(true);
    }

    // Run validations per field
    const errors: Err = { ...modalErrors };

    if (field === "history_number") {
      const strVal = String(value);
      if (strVal.length > 3) {
        errors.number = "Number cannot exceed 3 digits.";
      } else if (strVal.length === 3) {
        const digits = strVal.split("").map(Number);
        if (!isValidThreeDigit(digits)) {
          errors.number = "Three digit number does not pass priority check.";
        } else {
          errors.number = "";
        }
      } else {
        errors.number = "";
      }
      setModalErrors(errors);
      // Do NOT update type fields here to avoid recursive calls.
    }

    if (field === "history_amount") {
      if (!value || Number(value) <= 0) {
        errors.amount = "Amount must be greater than zero.";
      } else {
        errors.amount = "";
      }
      setModalErrors(errors);
    }
  };

  // When the history_number changes, update the type fields based on filtered options.
  useEffect(() => {
    if (editingRecord) {
      const filteredTypes = getFilteredTypeOptions();
      if (filteredTypes.length > 0) {
        // If current type is not in filtered options, select the first option.
        const currentInFiltered = filteredTypes.find(
          (opt) => opt.value === editingRecord.history_type_id
        );
        if (!currentInFiltered) {
          setEditingRecord((prev) =>
            prev
              ? {
                  ...prev,
                  history_type_id: filteredTypes[0].value,
                  history_type_name: filteredTypes[0].label,
                }
              : prev
          );
        }
      } else {
        // Clear type selection if no option matches.
        setEditingRecord((prev) =>
          prev
            ? {
                ...prev,
                history_type_id: -1,
                history_type_name: "",
              }
            : prev
        );
      }
    }
    // Only re-run when history_number or types change.
  }, [editingRecord?.history_number, types]);

  // Handle modal form submission
  const handleModalOk = async () => {
    if (!editingRecord) return;

    const errors: Err = {};
    const numStr = editingRecord.history_number;
    if (numStr.length > 3) {
      errors.number = "Number cannot exceed 3 digits.";
    } else if (numStr.length === 3) {
      const digits = numStr.split("").map(Number);
      if (!isValidThreeDigit(digits)) {
        errors.number = "Three digit number does not pass priority check.";
      }
    }
    if (!editingRecord.history_amount || editingRecord.history_amount <= 0) {
      errors.amount = "Amount must be greater than zero.";
    }

    setModalErrors(errors);
    // If there are any errors, do not proceed.
    if (Object.values(errors).some((msg) => msg)) {
      return;
    }

    if (!isDirty) {
      message.error("No changes made to update.");
      return;
    }

    // Construct payload with flag "U", preserving createdat and id from original record, and modified timestamp as current
    const payload = {
      data: [
        {
          flag: "U",
          number: editingRecord.history_number,
          gameid: editingRecord.history_game_id,
          game: editingRecord.history_game_name,
          typeid: editingRecord.history_type_id,
          type: editingRecord.history_type_name,
          amount: editingRecord.history_amount,
          createdat: editingRecord.history_created_at, // original creation timestamp
          id: editingRecord.history_id, // original id
          modified: dayjs().format("YYYY-MM-DD HH:mm:ss"),
          gamedate: editingRecord.history_date,
          uid: userId,
          group:editingRecord.history_group,
          grpname:editingRecord.history_groupname
        },
      ],
    };

    setLoading(true);
    try {
      await apiClient.post("/createorupdatedata", payload);
      message.success("Record updated successfully");
      setIsModalOpen(false);
      fetchHistory();
    } catch {
      message.error("Failed to update record");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`data-page${isDragging ? " is-drag-selecting" : ""}`}>
      <div className="header">
        <Link to={`/userGames`}>Games</Link>
        <Link to={'/insert'}>Insert</Link>
        <Link to={`/history/${gameId}/${gamename}`} className="active">
          HISTORY
        </Link>
        <Link to={`/data/${gameId}/${gamename}`}>TOTAL</Link>
        {queueAccess && <Link to="/queue-insert">QUEUE</Link>}
      </div>
      {loading ? (
        <div className="loading-container">
          <Spin size="large" />
        </div>
      ) : (
        <div>
          <div className="filter-header" style={{display:'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent:'space-evenly', flexWrap: 'wrap', gap: '1rem', padding: '1rem'}}>

          <DatePicker
            value={dayjs(selectedDate)}
            onChange={(date) =>
              setSelectedDate(date?.format("YYYY-MM-DD") || selectedDate)
            }
            />
            <QuickDates onPick={(d) => setSelectedDate(d.format("YYYY-MM-DD"))} />  <Select {...searchProps}
                  style={{ width: 180 }}
                  placeholder="Select Game"
                  value={selectedGame ? selectedGame.gameid : undefined}
                  onChange={(value: number) => {
                     const game = games.find((g) => g.gameid === value) || null;
                     setSelectedGame(game);
                  }}
                >
                  {games.map((game) => (
                    <Select.Option key={game.gameid} value={game.gameid}>
                      {game.gamename}
                    </Select.Option>
                  ))}
                </Select>
            <div style={{display:'flex', width: isMobile ? '100%' : '35%'}}>

              <label style={{ marginRight: "10px" }}>Group:</label>


  <Select {...searchProps}
    value={selectedGroup?.id} // sets the current value based on the selected group's id
    style={{ width: isMobile ? "100%" : "25%", marginBottom: "10px" }}
    onChange={(value) => {
      const group = userGroups.find((g) => g.id === value) || null;
      setSelectedGroup(group);
    }}
  >
    {userGroups.map((group) => (
      <Select.Option key={group.id} value={group.id}>
        {group.groupname}
      </Select.Option>
    ))}
  </Select>



                      </div>
            </div>
            <div className="filter-header" style={{ marginBottom: 16, display: "flex", gap: 8, flexWrap: 'wrap' }}>
        <Segmented<"type" | "undivided">
          className="sheet-kind history-view"
          value={view}
          onChange={(v) => {
            setView(v);
            localStorage.setItem("history-view", v);
          }}
          options={[{ value: "type", label: "By type" }, { value: "undivided", label: "Undivided" }]}
        />
        <Input
          placeholder="Search History Number"
          value={searchNumber}
          onChange={(e) => setSearchNumber(e.target.value)}
          onPressEnter={(e) => step(e.shiftKey ? -1 : 1)}
          style={{ width: 200 }}
        />
        <Input
          placeholder="Search History Amount"
          type="number"
          value={searchAmount}
          onChange={(e) => setSearchAmount(e.target.value)}
          onPressEnter={(e) => step(e.shiftKey ? -1 : 1)}
          style={{ width: 200 }}
        />
        {searching && (
          <div className="find-float">
            <FindNav count={matches.length} index={at} onStep={step} />
          </div>
        )}<input
  type="checkbox"
  onChange={handleSelectAll}
  checked={selectedIds.length === displayedRecords.length && displayedRecords.length > 0}
/> {searching ? "Select found" : "Select All"}
          <Button
          type="primary"
          danger
          onClick={handleDeleteSelected}
          disabled={!selectedIds.length}
        >
          Delete Selected{selectedIds.length ? ` (${selectedIds.length})` : ""}
        </Button>
        {selectedIds.length > 0 && (
          <Button onClick={() => setSelectedIds([])}>Clear</Button>
        )}
        {isMobile && (
          <Button onClick={() => setTimeOrder(order === "descend" ? "ascend" : "descend")}>
            Time: {order === "descend" ? "newest first" : order === "ascend" ? "oldest first" : "as saved"}
          </Button>
        )}
        <Button danger onClick={handleNukeAll} disabled={!selectedGame}>
          Delete Everything
        </Button>
        <span className="drag-select-hint">Tip: press a checkbox and drag over the rows to select many at once.</span>
      </div>
     <div style={{ maxHeight: isMobile ? '80vh' : 'auto', overflowY: isMobile ? 'auto' : 'visible', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
  {historyData.length === 0 ? (
    <div className="placeholder" style={{ padding: 20, textAlign: "center" }}>
      No history records found for the selected filters.
    </div>
  ) : (
    filteredTables
  )}
</div>

        </div>
      )}

      {/* Edit Modal */}
      <Modal
        title="Edit History"
        open={isModalOpen}
        onOk={handleModalOk}
        onCancel={() => setIsModalOpen(false)}
      >
        <div style={{ marginBottom: 10 }}>
          <label>Number:</label>
          <Input
            value={editingRecord?.history_number}
            onChange={(e) => handleModalChange("history_number", e.target.value)}
            onPressEnter={handleModalOk}
          />
          {modalErrors.number && (
            <div style={{ color: "red", fontSize: "12px" }}>
              {modalErrors.number}
            </div>
          )}
        </div>
        <div style={{ marginBottom: 10 }}>
          <label>Amount:</label>
          <Input
            type="number"
            value={editingRecord?.history_amount}
            onChange={(e) =>
              handleModalChange("history_amount", e.target.value)
            }
            onPressEnter={handleModalOk}
          />
          {modalErrors.amount && (
            <div style={{ color: "red", fontSize: "12px" }}>
              {modalErrors.amount}
            </div>
          )}
        </div>
        <div style={{ marginBottom: 10 }}>
          <label>Game:</label>
        <Select {...searchProps}
  value={editingRecord?.history_game_id}
  options={games.map(game => ({
    value: game.gameid,
    label: game.gamename
  }))}
  onChange={(value: number, option?: { value: number; label: string; } | { value: number; label: string; }[] | undefined) => {
    const label = typeof option === 'object' && option !== null && 'label' in option ? option.label : '';
    setEditingRecord(prev => prev && ({
      ...prev,
      history_game_id: value,
      history_game_name: label
    }));
    if (
      originalRecord &&
      value !== originalRecord.history_game_id
    ) {
      setIsDirty(true);
    }
  }}
  style={{ width: "100%" }}
/>
        </div>
        <div style={{ marginBottom: 10 }}>
          <label>Type:</label>
          <Select {...searchProps}
            value={editingRecord?.history_type_id}
            options={getFilteredTypeOptions()}
            onChange={(value: number, option?: { value: number; label: string; } | { value: number; label: string; }[] | undefined) => {
              const newTypeId = Number(value);
              const label = typeof option === 'object' && option !== null && 'label' in option ? option.label : '';
              setEditingRecord((prev) =>
                prev
                  ? {
                      ...prev,
                      history_type_id: newTypeId,
                      history_type_name: label,
                    }
                  : prev
              );
              if (
                originalRecord &&
                editingRecord &&
                newTypeId !== originalRecord.history_type_id
              ) {
                setIsDirty(true);
              }
            }}
            style={{ width: "100%" }}
          />
        </div>
      </Modal>
    </div>
  );
};

export default HistoryTable;
