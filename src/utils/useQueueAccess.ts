import { useEffect, useState } from "react";
import { apiClient } from "./api";
import { useUserStore } from "../store/store";

// Whether this account may see the message queue. The server decides by account id.
export const useQueueAccess = () => {
  const { userRole, userId } = useUserStore();
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    setAllowed(false);
    if (userRole !== "user") return;
    apiClient
      .get<{ allowed: boolean }>("/queue-access")
      .then((res) => setAllowed(res.data.allowed))
      .catch(() => undefined);
  }, [userRole, userId]);

  return allowed;
};
