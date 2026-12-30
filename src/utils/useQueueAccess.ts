import { useEffect, useState } from "react";
import { apiClient } from "./api";
import { useUserStore } from "../store/store";

// one request per login, shared by the header, the page links and the phone's bottom bar
let asked: { key: string; answer: Promise<boolean> } | null = null;
const ask = (key: string) => {
  if (asked?.key !== key) {
    const answer = apiClient.get<{ allowed: boolean }>("/queue-access").then((res) => res.data.allowed);
    answer.catch(() => (asked = null));
    asked = { key, answer };
  }
  return asked.answer;
};

// Whether this account may see the message queue. The server decides by account id.
export const useQueueAccess = () => {
  const { userRole, userId } = useUserStore();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    setAllowed(false);
    if (userRole !== "user") return;
    ask(String(userId))
      .then(setAllowed)
      .catch(() => undefined);
  }, [userRole, userId]);

  return allowed;
};
