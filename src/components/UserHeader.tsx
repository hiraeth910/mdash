import React from "react";
import { Link, useLocation } from "react-router-dom";
import "../InsertHistory.css";

// The user's page header, for the queue screens. Phones use the bottom bar instead.
const LINKS = [
  ["/userGames", "Games"],
  ["/insert", "Insert"],
  ["/history", "HISTORY"],
  ["/data", "TOTAL"],
  ["/queue-insert", "QUEUE"],
];

const UserHeader: React.FC = () => {
  const { pathname } = useLocation();
  return (
    <div className="header">
      {LINKS.map(([to, label]) => (
        <Link key={to} to={to} className={pathname === to ? "active" : ""}>
          {label}
        </Link>
      ))}
    </div>
  );
};

export default UserHeader;
