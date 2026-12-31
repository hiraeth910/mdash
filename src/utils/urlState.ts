import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import dayjs, { type Dayjs } from "dayjs";

// Keeps what is picked on a screen in the address, so a reload or a shared link comes back the same.
// The address is rewritten in place: no history entries, and nothing re-renders because of it.
type Value = string | number | null | undefined;

export const urlParam = (key: string): string | null => new URLSearchParams(window.location.search).get(key);

// null or "" removes a parameter; undefined leaves it as it is
const write = (values: Record<string, Value>) => {
  const url = new URL(window.location.href);
  Object.entries(values).forEach(([key, value]) => {
    if (value === undefined) return;
    if (value === null || value === "") url.searchParams.delete(key);
    else url.searchParams.set(key, String(value));
  });
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
};

export const useUrlSync = (values: Record<string, Value>) => {
  // navigating (as Insert does) rewrites the address, so write again afterwards
  const { pathname, search } = useLocation();
  const text = JSON.stringify(values, (_, v) => (v === undefined ? "__keep" : v));
  useEffect(() => {
    write(Object.fromEntries(Object.entries(JSON.parse(text) as Record<string, Value>).map(([k, v]) => [k, v === "__keep" ? undefined : v])));
  }, [text, pathname, search]);
};

// A plain value: read from the address once, written back as it changes. The default stays out.
export function useUrlState<T extends string | number | null>(key: string, initial: T, parse: (text: string) => T = (t) => t as T) {
  const [value, setValue] = useState<T>(() => {
    const text = urlParam(key);
    return text === null ? initial : parse(text);
  });
  useUrlSync({ [key]: value === initial ? null : value });
  return [value, setValue] as const;
}

const ISO = "YYYY-MM-DD";
const isDate = (text: string | null): text is string => !!text && /^\d{4}-\d{2}-\d{2}$/.test(text) && dayjs(text).isValid();

// A date as "YYYY-MM-DD". Today (or the screen's own default) is left out of the address, so a
// link opened or a tab reloaded tomorrow does not stay on an old day.
export function useUrlDate(key: string, initial: string = dayjs().format(ISO)) {
  const [value, setValue] = useState<string>(() => {
    const text = urlParam(key);
    return isDate(text) ? text : initial;
  });
  useUrlSync({ [key]: value === initial ? null : value });
  return [value, setValue] as const;
}

// The same for screens that hold the date as a dayjs value.
export function useUrlDay(key: string, initial: () => Dayjs = () => dayjs()) {
  const [value, setValue] = useState<Dayjs>(() => {
    const text = urlParam(key);
    return isDate(text) ? dayjs(text) : initial();
  });
  const text = value.format(ISO);
  useUrlSync({ [key]: text === initial().format(ISO) ? null : text });
  return [value, setValue] as const;
}

// A pick from a list that loads later (a game, a group): put back when the list arrives.
export function useUrlChoice<T>(key: string, options: T[], idOf: (option: T) => string | number, current: T | null | undefined, restore: (option: T) => void) {
  const wanted = useRef(urlParam(key));
  useEffect(() => {
    if (wanted.current === null || options.length === 0) return;
    const option = options.find((o) => String(idOf(o)) === wanted.current);
    wanted.current = null;
    if (option) restore(option);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options]);
  // while still waiting for the list, leave the address alone
  useUrlSync({ [key]: wanted.current !== null ? undefined : current != null ? idOf(current) : null });
}
