import React, { useEffect, useState } from "react";
import { urlParam, useUrlSync } from "./utils/urlState";
import QuickDates from "./components/QuickDates";
import { DatePicker, Table, message } from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs, { Dayjs } from "dayjs";
import { Link } from "react-router-dom";
import { apiClient } from "./utils/api";
import { checkAuthAndHandleLogout } from "./authcheck";
import "./datatable.css";

const { RangePicker } = DatePicker;

interface UserDayStat {
  day: string;
  user_id: number | null;
  username: string | null;
  images: number;
  events: number;
}

// How many images went to ChatGPT, day by day: each user's pastes on Insert History, and the ones
// the server read from the image queue.
const QUEUE_NAME = "Server (image queue)";
const ImagePasteStats: React.FC = () => {
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => [
    dayjs(urlParam("from") ?? dayjs().subtract(6, "day")),
    dayjs(urlParam("to") ?? dayjs()),
  ]);
  useUrlSync({ from: range[0].format("YYYY-MM-DD"), to: range[1].format("YYYY-MM-DD") });
  const [rows, setRows] = useState<UserDayStat[]>([]);
  const [loading, setLoading] = useState(false);

  const fetchStats = async (start: Dayjs, end: Dayjs) => {
    setLoading(true);
    try {
      const stillLoggedIn = await checkAuthAndHandleLogout();
      if (!stillLoggedIn) return;
      const response = await apiClient.get<UserDayStat[]>("/image-paste-stats", {
        params: { start: start.format("YYYY-MM-DD"), end: end.format("YYYY-MM-DD") },
      });
      setRows(response.data || []);
    } catch {
      message.error("Failed to load paste stats");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStats(range[0], range[1]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onRangeChange = (dates: [Dayjs | null, Dayjs | null] | null) => {
    if (!dates || !dates[0] || !dates[1]) return;
    const next: [Dayjs, Dayjs] = [dates[0], dates[1]];
    setRange(next);
    fetchStats(next[0], next[1]);
  };

  const totals = rows.reduce(
    (acc, r) => ({ images: acc.images + r.images, events: acc.events + r.events }),
    { images: 0, events: 0 }
  );
  const userCount = new Set(rows.filter((r) => r.username !== QUEUE_NAME).map((r) => r.user_id)).size;
  const queued = rows.filter((r) => r.username === QUEUE_NAME).reduce((sum, r) => sum + r.images, 0);

  const columns: ColumnsType<UserDayStat> = [
    { title: "Date", dataIndex: "day", key: "day", render: (d: string) => dayjs(d).format("ddd D MMM YYYY") },
    { title: "User", dataIndex: "username", key: "username", render: (u: string | null) => u ?? "(deleted user)" },
    { title: "Images", dataIndex: "images", key: "images", align: "right" },
    { title: "Requests", dataIndex: "events", key: "events", align: "right" },
  ];

  return (
    <div className="data-page">
      <div className="header top-nav">
        <Link to="/users">Users</Link>
        <Link to="/games">Games</Link>
        <Link to="/groups">Groups</Link>
        <Link to="/result/:gameid/:gamename">Settlement</Link>
        <Link to="/summary">Day</Link>
        <Link to="/compare">Compare</Link>
        <Link to="/image-paste-stats" className="active">ChatGPT pastes</Link>
      </div>
      <div className="new-header" style={{ maxHeight: "none" }}>
        <h2>Images read by ChatGPT</h2>
        <div className="inputs-row" style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <RangePicker value={range} format="DD-MM-YYYY" onChange={onRangeChange} allowClear={false} />
          <QuickDates onPick={(d) => onRangeChange([d, d])} />
        </div>
      </div>

      <div className="compare-summary" style={{ margin: "4px 0 16px" }}>
        {totals.images} image{totals.images === 1 ? "" : "s"} in this range: {totals.images - queued} pasted by {userCount} user{userCount === 1 ? "" : "s"}, {queued} read by the server
      </div>

      <Table<UserDayStat>
        dataSource={rows}
        columns={columns}
        rowKey={(r) => `${r.day}-${r.user_id}-${r.username}`}
        loading={loading}
        pagination={false}
        locale={{ emptyText: "No images were sent to ChatGPT in this range." }}
      />
    </div>
  );
};

export default ImagePasteStats;
