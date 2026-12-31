import React, { useState } from "react";
import { useUrlState } from "./utils/urlState";
import { Button, Input, Modal, message } from "antd";
import { SearchOutlined } from "@ant-design/icons";
import UserHeader from "./components/UserHeader";
import { matching, useAssignments } from "./QueuedGroups";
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
  const [ticked, setTicked] = useState<string[]>([]);
  // only rows on screen count, so a search never leaves a hidden one to be deleted
  const selected = matching(assignments, search)
    .map((r) => r.source_group)
    .filter((n) => ticked.includes(n));
  const confirmDelete = () =>
    Modal.confirm({
      title: <span style={{ color: "var(--color-heading)" }}>Delete {selected.length} WhatsApp group{selected.length === 1 ? "" : "s"}?</span>,
      content: <span style={{ color: "var(--color-text)" }}>Their games and groups are removed from your list. Messages are not deleted.</span>,
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        const failed = await assignments.hideMany(selected);
        setTicked(failed);
        if (failed.length) message.error(`Could not delete: ${failed.join(", ")}`);
        else message.success("Deleted");
      },
    });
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
        <AssignmentTransfer assignments={assignments} selected={selected} />
        {selected.length > 0 && (
          <Button danger onClick={confirmDelete}>
            Delete {selected.length}
          </Button>
        )}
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
      <QueuedGroups assignments={assignments} search={search} selected={selected} onSelect={setTicked} />
    </div>
  );
};

export default QueuedPage;
