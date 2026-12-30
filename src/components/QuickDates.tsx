import React from "react";
import { Button } from "antd";
import dayjs, { type Dayjs } from "dayjs";

// "Today" and "Yesterday" beside a date field. `today` is for screens whose day does not turn at
// midnight.
const QuickDates: React.FC<{ onPick: (day: Dayjs) => void; today?: string }> = ({ onPick, today }) => {
  const day = () => (today ? dayjs(today) : dayjs());
  return (
    <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
      <Button onClick={() => onPick(day())}>Today</Button>
      <Button onClick={() => onPick(day().subtract(1, "day"))}>Yesterday</Button>
    </span>
  );
};

export default QuickDates;
