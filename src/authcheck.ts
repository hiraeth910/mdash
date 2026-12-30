import { useUserStore } from "./store/store";
import { apiClient } from "./utils/api";
import { isSessionExpired } from "./utils/session";

// Several parts of a page ask at once: they share one check, and a good answer holds for a few
// seconds. A session ended in between is still caught, as every other request would be refused.
let recent: { userId: number; at: number; check: Promise<boolean | void> } | null = null;

export function checkAuthAndHandleLogout(): Promise<boolean | void> {
  const userId = useUserStore.getState().userId;
  if (userId != null && !isSessionExpired() && recent?.userId === userId && Date.now() - recent.at < 10_000) return recent.check;
  const check = runCheck();
  if (userId != null) {
    recent = { userId, at: Date.now(), check };
    check.then((ok) => {
      if (!ok) recent = null;
    });
  }
  return check;
}

async function runCheck(): Promise<boolean | void> {
  try {
    const userId = useUserStore.getState().userId;
    if (userId == null) return; // No logged-in user, skip

    if (isSessionExpired()) {
      useUserStore.getState().logout();
      window.location.href = '/';
      return;
    }

    const response = await apiClient.get('/authorize', {
      headers: {
        'x-userid': userId, // number is fine; axios/stringify handles it
      },
      validateStatus: () => true, // Prevent axios from throwing on 401
    });

    if (
      response.status === 401 ||
      response?.data?.modifiedAfterLogin === true
    ) {
      useUserStore.getState().logout();
      window.location.href = '/';
      return;
    }

    return true;
  } catch (error) {
    console.error('Auth check failed:', error);
    return;
  }
}