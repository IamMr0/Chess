"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { confirmAccountChange, requestAccount, type AccountAction, type AccountUser } from "@/lib/auth-client";

type Credentials = { username: string; password: string };

type Account = {
  user: AccountUser | null;
  ready: boolean;
  sessionError: string | null;
  refreshSession: () => Promise<void>;
  changeAccount: (action: AccountAction, credentials?: Credentials) => Promise<void>;
};

const AccountContext = createContext<Account | null>(null);
const accountUpdateKey = "pixel-gambit-account";
const sessionCheckInterval = 60_000;

function notifyAccountChange(channel: BroadcastChannel | null) {
  try {
    if (channel) channel.postMessage("changed");
    else localStorage.setItem(accountUpdateKey, Math.random().toString());
  } catch {
    // Browsers can block cross-tab notifications. Visible tabs still recheck.
  }
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [ready, setReady] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const sessionRequest = useRef<AbortController | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const changingAccount = useRef(false);
  const refreshQueued = useRef(false);

  const refreshSession = useCallback(async () => {
    // An older session response must not overwrite a sign-in or sign-out.
    if (changingAccount.current) {
      refreshQueued.current = true;
      return;
    }
    sessionRequest.current?.abort();
    const controller = new AbortController();
    sessionRequest.current = controller;
    try {
      const sessionUser = await requestAccount("session", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setUser((current) => current?.username === sessionUser?.username ? current : sessionUser);
      setSessionError(null);
    } catch {
      if (!controller.signal.aborted) {
        setSessionError("Couldn’t check your sign-in status.");
      }
    } finally {
      if (!controller.signal.aborted) {
        sessionRequest.current = null;
        setReady(true);
      }
    }
  }, []);

  useEffect(() => {
    let updates: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") updates = new BroadcastChannel(accountUpdateKey);
    } catch {
      // Storage events and the visible-tab checks can still refresh the session.
    }
    channel.current = updates;
    updates?.addEventListener("message", refreshSession);

    function checkWhenVisible() {
      if (document.visibilityState === "visible") void refreshSession();
    }
    function checkStorage(event: StorageEvent) {
      if (event.key === accountUpdateKey) void refreshSession();
    }
    function checkRestoredPage(event: PageTransitionEvent) {
      if (event.persisted) checkWhenVisible();
    }

    void refreshSession();
    document.addEventListener("visibilitychange", checkWhenVisible);
    window.addEventListener("online", refreshSession);
    window.addEventListener("pageshow", checkRestoredPage);
    window.addEventListener("storage", checkStorage);
    const timer = window.setInterval(checkWhenVisible, sessionCheckInterval);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkWhenVisible);
      window.removeEventListener("online", refreshSession);
      window.removeEventListener("pageshow", checkRestoredPage);
      window.removeEventListener("storage", checkStorage);
      updates?.close();
      channel.current = null;
      sessionRequest.current?.abort();
    };
  }, [refreshSession]);

  const changeAccount = useCallback(async (action: AccountAction, credentials?: Credentials) => {
    if (changingAccount.current) throw new Error("An account request is already in progress.");
    changingAccount.current = true;
    sessionRequest.current?.abort();
    sessionRequest.current = null;
    let checkedSession = false;
    try {
      const expected = await requestAccount(action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials ?? {}),
      });
      notifyAccountChange(channel.current);
      const { user: sessionUser, error } = await confirmAccountChange(action, expected);
      if (sessionUser !== undefined) {
        checkedSession = true;
        setUser(sessionUser);
        setReady(true);
        setSessionError(null);
      }
      if (error) throw new Error(error);
    } finally {
      changingAccount.current = false;
      if (refreshQueued.current || !checkedSession) {
        refreshQueued.current = false;
        void refreshSession();
      }
    }
  }, [refreshSession]);

  return (
    <AccountContext.Provider value={{ user, ready, sessionError, refreshSession, changeAccount }}>
      {children}
    </AccountContext.Provider>
  );
}

export function useAccount() {
  const account = useContext(AccountContext);
  if (!account) throw new Error("useAccount must be used within AccountProvider.");
  return account;
}
