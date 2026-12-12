export type AccountUser = { username: string };
export type AccountAction = "login" | "register" | "logout";

export async function requestAccount(
  endpoint: AccountAction | "session",
  init?: RequestInit,
): Promise<AccountUser | null> {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const parentSignal = init?.signal;
  if (parentSignal?.aborted) cancel();
  else parentSignal?.addEventListener("abort", cancel, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    cancel();
  }, endpoint === "session" ? 8_000 : 20_000);

  try {
    let response: Response;
    try {
      response = await fetch(`/api/auth/${endpoint}`, {
        ...init,
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      throw new Error("Couldn’t reach the account service. Try again.");
    }

    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = data && typeof data === "object" && "error" in data ? data.error : null;
      throw new Error(typeof error === "string" && error ? error : "The account request failed. Try again.");
    }
    if (data && typeof data === "object" && "user" in data) {
      const user = data.user;
      if (user === null && (endpoint === "session" || endpoint === "logout")) return null;
      if (endpoint !== "logout" && user && typeof user === "object" &&
          "username" in user && typeof user.username === "string") {
        return { username: user.username };
      }
    }
    throw new Error("The account service returned an unexpected response. Try again.");
  } catch (error) {
    if (timedOut) throw new Error("The account service took too long to respond. Check your sign-in status and try again.");
    throw error;
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener("abort", cancel);
  }
}

export async function confirmAccountChange(action: AccountAction, expected: AccountUser | null) {
  // The mutation response says what the server did. The session read sees which
  // cookie the browser kept, including a change from another tab.
  const user = await requestAccount("session").catch(() => undefined);
  if (user !== undefined && user?.username === expected?.username) return { user, error: null };

  const error = {
    login: "Couldn’t confirm sign-in. Check that cookies are enabled and try again.",
    register: "Your account was created, but sign-in couldn’t be confirmed. Check that cookies are enabled, then log in.",
    logout: "Couldn’t confirm that you were logged out. Check your sign-in status.",
  }[action];
  return { user, error };
}
