import { useEffect, useState } from "react";
import dayjs from "dayjs";
import { fetchHolidays, type Holidays } from "../GameHolidays";

// Whether a game is closed on a date, by the weekly holiday list.
export const useHolidays = () => {
  const [holidays, setHolidays] = useState<Holidays>({});
  useEffect(() => {
    fetchHolidays()
      .then(setHolidays)
      .catch(() => undefined);
  }, []);
  return (gameid: number | null | undefined, date: string) => gameid != null && !!holidays[dayjs(date).day()]?.includes(gameid);
};
