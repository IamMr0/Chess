"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useAccount } from "./account";
import styles from "./account.module.css";
import { Icon } from "./icons";

type Mode = "login" | "register";
type FieldErrors = { username?: string; password?: string };

export function AccountControl() {
  const { user, ready, sessionError, refreshSession, changeAccount } = useAccount();
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const usernameInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const attachUsername = useCallback((input: HTMLInputElement | null) => {
    usernameInput.current = input;
    if (input && dialog.current?.open) input.focus();
  }, []);

  const registering = mode === "register";
  const title = user ? "Your account" : registering ? "Register" : "Log in";

  function openAccount() {
    setMode("login");
    setError(null);
    setFieldErrors({});
    dialog.current?.showModal();
    usernameInput.current?.focus();
    if (ready) void refreshSession();
  }

  function clearPassword() {
    if (passwordInput.current) passwordInput.current.value = "";
  }

  function closeAccount() {
    clearPassword();
    if (usernameInput.current) usernameInput.current.value = "";
    trigger.current?.focus();
  }

  function switchMode() {
    setMode(registering ? "login" : "register");
    setError(null);
    setFieldErrors({});
    clearPassword();
    usernameInput.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const fields = new FormData(event.currentTarget);
    const username = String(fields.get("username") ?? "");
    const password = String(fields.get("password") ?? "");
    const passwordLength = Array.from(password).length;
    const errors: FieldErrors = {};
    if (username.length < 3 || username.length > 20 || /[^A-Za-z0-9_]/.test(username)) {
      errors.username = "Enter 3–20 letters, numbers, or underscores.";
    }
    if (passwordLength < 8 || passwordLength > 128) {
      errors.password = "Enter a password with 8–128 characters.";
    }
    setError(null);
    setFieldErrors(errors);
    if (errors.username || errors.password) {
      (errors.username ? usernameInput : passwordInput).current?.focus();
      return;
    }

    setPending(true);
    try {
      await changeAccount(mode, { username, password });
      clearPassword();
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t sign in. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function logOut() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await changeAccount("logout");
      dialog.current?.close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Couldn’t log out. Try again.");
    } finally {
      setPending(false);
    }
  }

  return <>
    <button
      className={styles.trigger}
      ref={trigger}
      type="button"
      aria-haspopup="dialog"
      aria-controls="account-dialog"
      aria-label={user ? `Account for ${user.username}` : undefined}
      onClick={openAccount}
    >
      <Icon name="user" />
      <span>{user?.username ?? "Log in"}</span>
    </button>
    <dialog
      className={styles.dialog}
      ref={dialog}
      id="account-dialog"
      aria-labelledby="account-title"
      aria-describedby="account-description"
      onClose={closeAccount}
    >
      <header className={styles.dialogHeading}>
        <h2 id="account-title">{title}</h2>
        <button className={styles.close} type="button" aria-label="Close account dialog" onClick={() => dialog.current?.close()}>
          <Icon name="close" />
        </button>
      </header>
      <p className={styles.description} id="account-description">
        Games you start or join while signed in are available across browsers on this server. Guest games stay in this browser.
      </p>
      {sessionError && (
        <div className={styles.error} role="status">
          {sessionError}{" "}
          <button className={styles.textAction} type="button" onClick={() => void refreshSession()}>Try again</button>
        </div>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!ready ? (
        <p className={styles.description} role="status">Checking sign-in status…</p>
      ) : user ? (
        <div className={styles.accountDetails}>
          <p className={styles.identity}>Signed in as <strong>{user.username}</strong></p>
          <div className={styles.accountActions}>
            <Link href="/profile" className={styles.primary} onClick={() => dialog.current?.close()}>
              My profile <Icon name="user" />
            </Link>
            <Link href="/coach" className={styles.secondary} onClick={() => dialog.current?.close()}>
              Recent games <Icon name="arrow" />
            </Link>
            <button className={styles.secondary} type="button" onClick={logOut} disabled={pending}>
              {pending ? "Logging out…" : "Log out"}
            </button>
          </div>
        </div>
      ) : (
        <>
          <form className={styles.form} onSubmit={submit} noValidate>
            <div className={styles.field}>
              <label htmlFor="account-username">Username</label>
              <input
                ref={attachUsername}
                id="account-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                readOnly={pending}
                aria-invalid={Boolean(fieldErrors.username)}
                aria-describedby={fieldErrors.username || registering ? "account-username-hint" : undefined}
                onInput={() => {
                  if (fieldErrors.username) setFieldErrors((current) => ({ ...current, username: undefined }));
                }}
              />
              {(fieldErrors.username || registering) && (
                <p id="account-username-hint" className={fieldErrors.username ? styles.fieldError : styles.hint} role={fieldErrors.username ? "alert" : undefined}>
                  {fieldErrors.username ?? "3–20 letters, numbers, or underscores. Usernames are case-insensitive."}
                </p>
              )}
            </div>
            <div className={styles.field}>
              <label htmlFor="account-password">Password</label>
              <input
                ref={passwordInput}
                id="account-password"
                name="password"
                type="password"
                autoComplete={registering ? "new-password" : "current-password"}
                required
                readOnly={pending}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password || registering ? "account-password-hint" : undefined}
                onInput={() => {
                  if (fieldErrors.password) setFieldErrors((current) => ({ ...current, password: undefined }));
                }}
              />
              {(fieldErrors.password || registering) && (
                <p id="account-password-hint" className={fieldErrors.password ? styles.fieldError : styles.hint} role={fieldErrors.password ? "alert" : undefined}>
                  {fieldErrors.password ?? "8–128 characters. Spaces are allowed."}
                </p>
              )}
            </div>
            <button className={styles.primary} type="submit" disabled={pending}>
              {pending ? registering ? "Registering…" : "Logging in…" : title}
              {!pending && <Icon name="arrow" />}
            </button>
          </form>
          <p className={styles.modeSwitch}>
            {registering ? "Already have an account?" : "New to Pixel Gambit?"}{" "}
            <button className={styles.textAction} type="button" disabled={pending} onClick={switchMode}>
              {registering ? "Log in" : "Register"}
            </button>
          </p>
          <Link className={styles.guestProfile} href="/profile" onClick={() => dialog.current?.close()}>
            Guest profile <Icon name="arrow" />
          </Link>
        </>
      )}
    </dialog>
  </>;
}
