import React from "react";
import UserHeader from "./components/UserHeader";
import { useAssignments } from "./QueuedGroups";
import QueuedGroups from "./QueuedGroups";
import AssignmentTransfer from "./AssignmentTransfer";
import { useDocumentTitle } from "./utils/useDocumentTitle";
import "./QueuedMessages.css";

const QueuedPage: React.FC = () => {
  useDocumentTitle("Group assignments");
  const assignments = useAssignments();
  return (
    <div className="queued-page">
      <div className="insert-history-page queued-nav">
        <UserHeader />
      </div>
      <div className="queued-toolbar">
        <h2>Group assignments</h2>
        <AssignmentTransfer assignments={assignments} />
      </div>
      <QueuedGroups assignments={assignments} />
    </div>
  );
};

export default QueuedPage;
