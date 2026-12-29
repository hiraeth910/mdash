import React, { useEffect, useState } from "react";
import { Button, DatePicker, Modal, Progress, message } from "antd";
import dayjs from "dayjs";
import { apiClient } from "./utils/api";
import { useUserStore } from "./store/store";
import { getTabUserName, saveUserName } from "./utils/session";
import { Link, useNavigate } from "react-router-dom";
import CalculatorButton from "./Calculator";
import LiveClock from "./LiveClock";
import { FileTextOutlined } from "@ant-design/icons";

// Shown at the top of every page: who is logged in, and a Recalculate button for all of that
// account's groups (the platform admin's covers every admin's groups, a user's only their own).
const AdminBar: React.FC = () => {
  const { userRole, userId } = useUserStore();
  const [name, setName] = useState<string | null>(getTabUserName());
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(dayjs());
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const [percent, setPercent] = useState(0);
  const isSuper = userRole === "superadmin";
  const isUser = userRole === "user";
  const [queueAccess, setQueueAccess] = useState(false);

  // the server decides by account id who may see the message queue
  useEffect(() => {
    setQueueAccess(false);
    if (!isUser) return;
    apiClient
      .get<{ allowed: boolean }>("/queue-access")
      .then((res) => setQueueAccess(res.data.allowed))
      .catch(() => undefined);
  }, [isUser, userId]);

  // A login from before the name was remembered: look it up once.
  useEffect(() => {
    if (name || userId === null || isUser) return; // users cannot read the users list
    apiClient
      .get<{ users: { user_id: number; user_name: string }[] }>("/users")
      .then((res) => {
        const me = res.data.users.find((u) => u.user_id === Number(userId));
        if (me) {
          saveUserName(me.user_name);
          setName(me.user_name);
        }
      })
      .catch(() => undefined);
  }, [name, userId, isUser]);

  // The server answers only once, when it has finished, so this is an estimate: it climbs towards
  // 95% while waiting and jumps to 100% on success.
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setPercent((p) => (p >= 100 ? p : p + Math.max(0, (95 - p) * 0.15))), 200);
    return () => window.clearInterval(timer);
  }, [busy]);

  const recalculate = async () => {
    setPercent(0);
    setBusy(true);
    try {
      const res = await apiClient.post("/recalculate", { groupid: -1, date: date.format("YYYY-MM-DD") });
      if (res.status === 200) {
        setPercent(100);
        await new Promise((resolve) => setTimeout(resolve, 500)); // let 100% be seen
        message.success("Recalculation complete");
        setOpen(false);
        // pages showing recalculated figures refresh themselves
        window.dispatchEvent(new CustomEvent("recalculated", { detail: { date: date.format("YYYY-MM-DD") } }));
      } else {
        message.warning(`Unexpected response: ${res.status}`);
      }
    } catch {
      message.error("Recalculation failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="admin-bar">
        <span className="admin-bar__who">
          Logged in as <strong>{name ?? "…"}</strong>{" "}
          <span className="admin-bar__role">{isSuper ? "Platform admin" : isUser ? "User" : "Admin"}</span>
        </span>
        <LiveClock />
        <span className="admin-bar__tools">
          {!isUser && (
            <Link to="/insert-test" className="admin-bar__link">
              Practice insert
            </Link>
          )}
          {isUser && queueAccess && (
            <>
              <Link to="/queue-insert" className="admin-bar__link">
                Queue Insert
              </Link>
              <Link to="/queued" className="admin-bar__link">
                Group assignments
              </Link>
            </>
          )}
          {isSuper && (
            <Link to="/image-paste-stats" className="admin-bar__link">
              ChatGPT pastes
            </Link>
          )}
          <Button className="admin-bar__btn admin-bar__btn--notepad" icon={<FileTextOutlined />} onClick={() => navigate("/notepad")}>
            Notepad
          </Button>
          <CalculatorButton className="admin-bar__btn admin-bar__btn--calc" />
        <Button
          className="admin-bar__btn admin-bar__btn--recalc"
          onClick={() => {
            setDate(dayjs());
            setOpen(true);
          }}
        >
          Recalculate
        </Button>
        </span>
      </div>
      <Modal
        title={<span style={{ color: "var(--color-heading)" }}>{isUser ? "Recalculate your groups" : "Recalculate all groups"}</span>}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={recalculate}
        okText="Yes, recalculate"
        confirmLoading={busy}
      >
        <div style={{ color: "var(--color-text)", display: "flex", flexDirection: "column", gap: 12 }}>
          <span>
            This recalculates profit and loss for {isUser ? "the groups assigned to you" : `every group ${isSuper ? "of every admin" : "in your account"}`} on the
            date below. It cannot be undone.
          </span>
          <DatePicker
            value={date}
            format="DD-MM-YYYY"
            allowClear={false}
            onChange={(d) => d && setDate(d)}
            disabledDate={(d) => d.isBefore(dayjs().subtract(30, "day"), "day") || d.isAfter(dayjs(), "day")}
          />
          {busy && (
            <>
              <Progress percent={Math.floor(percent)} status="active" showInfo={false} />
              <span>{Math.floor(percent)}% recalculated</span>
            </>
          )}
        </div>
      </Modal>
    </>
  );
};

export default AdminBar;
