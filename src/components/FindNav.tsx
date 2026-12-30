import React from "react";
import { Button } from "antd";
import { DownOutlined, UpOutlined } from "@ant-design/icons";
import "../InsertHistory.css";
import "../InsertHistory.css";

// "3 of 44" with up and down arrows, as in a code editor's find box.
const FindNav: React.FC<{ count: number; index: number; onStep: (step: 1 | -1) => void }> = ({ count, index, onStep }) => (
  <span className="find-nav">
    <span role="status">{count ? `${index + 1} of ${count}` : "No results"}</span>
    <Button size="small" icon={<UpOutlined />} aria-label="Previous match" title="Previous (Shift+Enter)" disabled={!count} onClick={() => onStep(-1)} />
    <Button size="small" icon={<DownOutlined />} aria-label="Next match" title="Next (Enter)" disabled={!count} onClick={() => onStep(1)} />
  </span>
);

export default FindNav;
