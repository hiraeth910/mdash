import React from "react";
import { useUrlState } from "./utils/urlState";
import { Input } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import UserHeader from "./components/UserHeader";
import { useAssignments } from "./QueuedGroups";
import QueuedGroups from "./QueuedGroups";
import AssignmentTransfer from "./AssignmentTransfer";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import "./QueuedMessages.css";

const QueuedPage: React.FC = () => {
  useDocumentTitle("Group assignments");
  const assignments = useAssignments();
  const [search, setSearch] = useUrlState<string>("q", "");
  // WhatsApp groups this user has assigned; a group with two games counts once
  const subscribed = new Set(assignments.list.filter((a) => a.gameid !== null).map((a) => a.source_group)).size;
  return (
    <div className="queued-page">
      <div className="insert-history-page queued-nav">
        <UserHeader />
      </div>
      <div className="queued-toolbar">
        <h2>Group assignments</h2>
        <span className="queued-count">
          {subscribed} group{subscribed === 1 ? "" : "s"} subscribed
        </span>
        <AssignmentTransfer assignments={assignments} />
        <Input
          className="queued-assign__search"
          allowClear
          prefix={<SearchOutlined />}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search WhatsApp group"
          aria-label="Search groups"
        />
      </div>
      <QueuedGroups assignments={assignments} search={search} />
    </div>
  );
};

export default QueuedPage;
