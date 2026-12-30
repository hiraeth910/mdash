import React, { useEffect, useState } from "react";
import { Modal, Select, message } from "antd";
import { apiClient } from "./utils/api";

// games closed on each weekday, keyed as dayjs().day(): 0 is Sunday
export type Holidays = Record<number, number[]>;

const WEEK = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [0, "Sunday"],
] as const;

export const fetchHolidays = async (): Promise<Holidays> => {
  const { data } = await apiClient.get<{ days: { weekday: number; gameids: number[] }[] }>("/game-holidays");
  return Object.fromEntries(data.days.map((d) => [d.weekday, d.gameids]));
};

interface Props {
  open: boolean;
  games: { gameid: number; gamename: string }[];
  holidays: Holidays;
  onClose: () => void;
  onSaved: (holidays: Holidays) => void;
}

const GameHolidays: React.FC<Props> = ({ open, games, holidays, onClose, onSaved }) => {
  const [week, setWeek] = useState<Holidays>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setWeek(holidays);
  }, [open, holidays]);

  // ids of games that no longer exist are dropped
  const known = (ids?: number[]) => (ids ?? []).filter((id) => games.some((g) => g.gameid === id));

  const save = async () => {
    setSaving(true);
    const days = WEEK.map(([weekday]) => ({ weekday, gameids: known(week[weekday]) }));
    try {
      await apiClient.put("/game-holidays", { days });
      message.success("Holidays saved");
      onSaved(Object.fromEntries(days.map((d) => [d.weekday, d.gameids])));
      onClose();
    } catch {
      message.error("Failed to save the holidays");
    }
    setSaving(false);
  };

  return (
    <Modal
      title={<span style={{ color: "var(--color-heading)" }}>Weekly holidays</span>}
      open={open}
      onCancel={onClose}
      onOk={save}
      okText="Save"
      confirmLoading={saving}
    >
      <p style={{ color: "var(--color-text-muted)" }}>Pick the games that are closed on each day. No result is asked for them.</p>
      <table className="holiday-table">
        <tbody>
          {WEEK.map(([weekday, name]) => (
            <tr key={weekday}>
              <th scope="row">{name}</th>
              <td>
                <Select<number[]>
                  mode="multiple"
                  aria-label={`Games closed on ${name}`}
                  placeholder="No holidays"
                  value={known(week[weekday])}
                  onChange={(ids) => setWeek((w) => ({ ...w, [weekday]: ids }))}
                  options={games.map((g) => ({ value: g.gameid, label: g.gamename.trim() }))}
                  optionFilterProp="label"
                  style={{ width: "100%" }}
                  getPopupContainer={() => document.body}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
};

export default GameHolidays;
