"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { LanguageSwitch } from "@/components/LanguageSwitch";
import { LyreMark } from "@/components/LyreMark";
import {
  askNewPassword, changeEmail, changePassword, changePlayerName, confirmCode, deleteAccount, MIN_PASSWORD, readPending, refreshAccount, register, savePending, sendAgain,
  setPassword, signIn, signOut, tidyName, useAccount, type Account, type Pending,
} from "@/lib/account";
import { useT, type Speak } from "@/lib/language";

import css from "./Account.module.css";

export type AccountView = "sign-in" | "register" | "forgot" | "code" | "new-password" | "profile" | "settings" | "name" | "email" | "password" | "delete" | "gone" | "asked";
type Go = (view: AccountView) => void;

type Props = {
  /** Where an email leads back to, with everything needed there (the room code). */
  to: string;
  first?: "sign-in" | "register";
  /** Signed in: goes on from here instead of showing the profile. */
  onSignedIn?: () => void;
  onClose: () => void;
};

/** The account in front of any page: signing in, creating one, the profile and its settings. */
export function AccountPanel({ onClose, ...rest }: Props) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);
  // Outside the page's own frame, so that it looks the same everywhere.
  return createPortal(
    <dialog
      ref={dialog} className={css.window} aria-label={t("Your account")}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <Pane className={css.pane}>
        <button type="button" className={css.close} aria-label={t("Close")} onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden><path d="M5 5l14 14M19 5 5 19" /></svg></button>
        <Views {...rest} onClose={onClose} />
      </Pane>
    </dialog>, document.body);
}

export function Pane({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div className={`${css.plate} ${className}`}>
      {["tl", "tr", "bl", "br"].map((corner) => <svg key={corner} className={css.corner} data-at={corner} viewBox="0 0 30 30" aria-hidden><path d="M29 2H2v27M29 8H8v14h12v-8h-6" /></svg>)}
      <LanguageSwitch className={css.language} />
      {children}
    </div>
  );
}

function Views({ to, first = "sign-in", onSignedIn, onClose }: Props) {
  const t = useT();
  const account = useAccount();
  const [pending, setPending] = useState(readPending);
  const [view, setView] = useState<AccountView>(() => (account ? "profile" : pending ? "code" : first));
  const top = useRef<HTMLDivElement>(null);
  const go: Go = (next) => setView(next);
  // Each step begins at its first field; a screen reader hears its title.
  useEffect(() => { (top.current?.querySelector<HTMLElement>("input:not([hidden])") ?? top.current?.querySelector<HTMLElement>("h2"))?.focus({ preventScroll: true }); }, [view]);

  const wait = (kind: Pending["kind"], email: string) => { const next = { kind, email: email.trim(), at: Date.now() }; savePending(next); setPending(next); setView("code"); };
  const drop = () => { savePending(null); setPending(null); };
  const over = useRef(false);
  const entered = () => { if (over.current) return; over.current = true; drop(); if (onSignedIn) onSignedIn(); else setView("profile"); };

  // Confirmed in another tab, by the link in the email: this one goes on too.
  const outside = view === "sign-in" || view === "register" || (view === "code" && pending?.kind === "signup");
  const id = account?.id, went = useRef(entered);
  useEffect(() => { went.current = entered; });
  useEffect(() => { if (id && outside) went.current(); }, [id, outside]);
  // Signed out in another tab.
  const lost = account === null && ["profile", "settings", "name", "email", "password", "delete"].includes(view);
  const shown = lost ? "sign-in" : view;

  return (
    <div ref={top} className={css.view} key={shown}>
      {shown === "sign-in" && <SignIn go={go} onDone={entered} onUnconfirmed={(email) => { wait("signup", email); void sendAgain({ kind: "signup", email, at: 0 }, to); }} />}
      {shown === "register" && <Register to={to} go={go} onSent={(email) => wait("signup", email)} />}
      {shown === "forgot" && <Forgot to={to} go={go} onSent={(email) => wait("recovery", email)} />}
      {shown === "code" && pending && <Code pending={pending} to={to} onDone={() => { if (pending.kind === "recovery") { drop(); setView("new-password"); } else entered(); }} onBack={() => { drop(); setView(pending.kind === "recovery" ? "sign-in" : "register"); }} onSignIn={() => { drop(); setView("sign-in"); }} />}
      {shown === "new-password" && <NewPassword onDone={entered} />}
      {account && shown === "profile" && <Profile account={account} go={go} onClose={onClose} />}
      {account && shown === "settings" && <Settings account={account} go={go} />}
      {account && shown === "name" && <Name account={account} go={go} />}
      {account && shown === "email" && <Email to={to} go={go} />}
      {account && shown === "password" && <Password account={account} go={go} />}
      {account && shown === "delete" && <Delete account={account} go={go} />}
      {shown === "asked" && <Told title={t("Two messages are on their way")} onBack={() => go("settings")}>{t("One went to your present address, one to the new one. Your email changes as soon as you have agreed in both.")}</Told>}
      {shown === "gone" && <Told title={t("Your account is deleted")} onBack={onClose} label={t("CLOSE")}>{t("Your profile and your songs are gone. You can go on playing as a guest.")}</Told>}
    </div>
  );
}

// ── Pieces ──────────────────────────────────────────────────────────────────

const Head = ({ title, children }: { title: string; children?: ReactNode }) => <header><LyreMark /><h2 tabIndex={-1}>{title}</h2>{children && <p>{children}</p>}</header>;

/** A form that sends itself and shows what went wrong. */
function Sheet({ action, label, tone, onDone, children, after }: { action: (data: Record<string, string>) => Promise<string>; label: string; tone?: "danger"; onDone: (data: Record<string, string>) => void; children: ReactNode; after?: ReactNode }) {
  const t = useT();
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = Object.fromEntries([...new FormData(event.currentTarget)].map(([name, value]) => [name, String(value)]));
    setBusy(true);
    setProblem("");
    const wrong = await action(data);
    setBusy(false);
    if (wrong) setProblem(wrong); else onDone(data);
  };
  return (
    <form onSubmit={(event) => void submit(event)}>
      {children}
      <p className={css.problem} role="alert">{t.any(problem)}</p>
      <button type="submit" className={css.main} data-tone={tone} disabled={busy}>{busy ? t("ONE MOMENT…") : label}</button>
      {after && <div className={css.after}>{after}</div>}
    </form>
  );
}

const Field = ({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) => (
  <label className={css.field}><span>{label}</span><input required {...input} />{hint && <small>{hint}</small>}</label>
);
const EmailField = ({ label = "EMAIL", autoComplete = "email", ...rest }: { label?: string } & InputHTMLAttributes<HTMLInputElement>) => <Field label={useT().any(label)} name="email" type="email" autoComplete={autoComplete} autoCapitalize="none" spellCheck={false} maxLength={254} {...rest} />;
function PasswordField({ label = "PASSWORD", name = "password", fresh = false }: { label?: string; name?: string; fresh?: boolean }) {
  const t = useT();
  const [seen, setSeen] = useState(false);
  return (
    <div className={css.field}>
      <label><span>{t.any(label)}</span><input required name={name} type={seen ? "text" : "password"} autoComplete={fresh ? "new-password" : "current-password"} autoCapitalize="none" spellCheck={false} minLength={fresh ? MIN_PASSWORD : undefined} maxLength={72} /></label>
      <button type="button" className={css.eye} aria-pressed={seen} aria-label={t("Show the password")} onClick={() => setSeen(!seen)}>{seen ? t("HIDE") : t("SHOW")}</button>
      {fresh && <small>{t("At least {n} characters", { n: MIN_PASSWORD })}</small>}
    </div>
  );
}
/** For password managers: whose password this is. */
const Whose = ({ account }: { account: Account }) => <input hidden type="text" name="username" autoComplete="username" value={account.email} readOnly />;
const Other = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" className={css.link} onClick={onClick}>{children}</button>;
const Told = ({ title, children, onBack, label = "BACK" }: { title: string; children: ReactNode; onBack: () => void; label?: string }) => <><Head title={title}>{children}</Head><button type="button" className={css.main} onClick={onBack}>{useT().any(label)}</button></>;

// ── Outside ─────────────────────────────────────────────────────────────────

function SignIn({ go, onDone, onUnconfirmed }: { go: Go; onDone: () => void; onUnconfirmed: (email: string) => void }) {
  const t = useT();
  const unconfirmed = useRef(false);
  return (
    <>
      <Head title={t("Sign in")}>{t("For your own songs and your player name. Playing never needs an account.")}</Head>
      <Sheet
        label={t("SIGN IN")} onDone={({ email }) => (unconfirmed.current ? onUnconfirmed(email) : onDone())}
        action={async ({ email, password }) => { const { problem, unconfirmed: waits } = await signIn(email, password); unconfirmed.current = waits ?? false; return problem; }}
        after={<><Other onClick={() => go("register")}>{t("Create an account")}</Other><Other onClick={() => go("forgot")}>{t("Forgot your password?")}</Other></>}
      >
        <EmailField autoComplete="username" />
        <PasswordField />
      </Sheet>
    </>
  );
}

function Register({ to, go, onSent }: { to: string; go: Go; onSent: (email: string) => void }) {
  const t = useT();
  return (
    <>
      <Head title={t("Create an account")}>{t("Free, with a library for the songs you bring to Olympus.")}</Head>
      <Sheet
        label={t("CREATE MY ACCOUNT")} onDone={({ email }) => onSent(email)}
        action={({ name, email, password }) => (tidyName(name).length < 2 ? Promise.resolve("Your player name needs at least 2 characters.") : register(name, email, password, to))}
        after={<Other onClick={() => go("sign-in")}>{t("I have an account")}</Other>}
      >
        <Field label={t("PLAYER NAME")} name="name" minLength={2} maxLength={16} autoComplete="nickname" spellCheck={false} />
        <EmailField autoComplete="username" />
        <PasswordField fresh />
      </Sheet>
    </>
  );
}

function Forgot({ to, go, onSent }: { to: string; go: Go; onSent: (email: string) => void }) {
  const t = useT();
  return (
    <>
      <Head title={t("Forgot your password?")}>{t("We send you a code to choose a new one.")}</Head>
      <Sheet label={t("SEND ME A CODE")} action={({ email }) => askNewPassword(email, to)} onDone={({ email }) => onSent(email)} after={<Other onClick={() => go("sign-in")}>{t("Back to signing in")}</Other>}>
        <EmailField autoComplete="username" />
      </Sheet>
    </>
  );
}

const PAUSE_S = 60;
function Code({ pending, to, onDone, onBack, onSignIn }: { pending: Pending; to: string; onDone: () => void; onBack: () => void; onSignIn: () => void }) {
  const t = useT();
  const [sent, setSent] = useState(pending.at), [clock, setClock] = useState(() => Date.now()), [news, setNews] = useState("");
  useEffect(() => { const timer = window.setInterval(() => setClock(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const left = Math.ceil(PAUSE_S - (clock - sent) / 1000);
  const again = async () => { setSent(Date.now()); setClock(Date.now()); setNews(await sendAgain(pending, to) || "A new message is on its way."); };
  return (
    <>
      <Head title={t("Look at your email")}>{t.rich("We sent a code to {email}. Enter it here, or press the button in the message.", { email: <strong>{pending.email}</strong> })}</Head>
      <Sheet label={pending.kind === "signup" ? t("CONFIRM") : t("GO ON")} action={({ code }) => confirmCode(pending, code.replace(/\D/g, ""))} onDone={onDone} after={
        <>
          {left > 0 ? <span className={css.link}>{t("New code in {n} s", { n: left })}</span> : <Other onClick={() => void again()}>{t("Send a new code")}</Other>}
          <Other onClick={onBack}>{t("Another address")}</Other>
        </>
      }>
        <Field label={t("CODE")} name="code" className={css.code} inputMode="numeric" autoComplete="one-time-code" pattern="[\s\d]{6,12}" title={t("The digits from the message")} maxLength={12} placeholder="••••••" />
        <p className={css.news} role="status">{news}</p>
      </Sheet>
      <p className={css.small}>{pending.kind === "signup" ? <>{t("No message, not even among the junk? You may have an account already.")}{" "}<Other onClick={onSignIn}>{t("Sign in")}</Other></> : t("No message, not even among the junk? Then there may be no account with this address.")}</p>
    </>
  );
}

export function NewPassword({ onDone }: { onDone: () => void }) {
  const t = useT();
  const account = useAccount();
  return (
    <>
      <Head title={t("Choose a new password")}>{t("It replaces the one before, on all your devices.")}</Head>
      <Sheet label={t("SAVE MY PASSWORD")} action={({ password }) => setPassword(password)} onDone={onDone}>
        {account && <Whose account={account} />}
        <PasswordField label={t("NEW PASSWORD")} fresh />
      </Sheet>
    </>
  );
}

// ── Inside ──────────────────────────────────────────────────────────────────

const counted = (t: Speak, songs: number | null) => (songs === null ? "…" : songs === 1 ? t("1 song") : t("{n} songs", { n: songs }));
function Profile({ account, go, onClose }: { account: Account; go: Go; onClose: () => void }) {
  const t = useT();
  useEffect(() => { void refreshAccount(); }, []);
  return (
    <>
      <div className={css.portrait} aria-hidden>{account.playerName.charAt(0).toUpperCase() || <LyreMark />}</div>
      <h2 tabIndex={-1} className={css.name}>{account.playerName || " "}</h2>
      <p className={css.count}>{t.rich("{songs} in your library", { songs: <strong>{counted(t, account.songs)}</strong> })}{account.songs !== null && account.playable !== null && account.playable < account.songs && <small>{t("{n} of them ready to play", { n: account.playable })}</small>}</p>
      <Link href="/entries" className={css.main} onClick={onClose}>{t("MY LIBRARY")}</Link>
      <div className={css.pair}>
        <button type="button" onClick={() => go("settings")}>{t("SETTINGS")}</button>
        <button type="button" onClick={() => void signOut().then(onClose)}>{t("SIGN OUT")}</button>
      </div>
    </>
  );
}

function Settings({ account, go }: { account: Account; go: Go }) {
  const t = useT();
  const rows: [AccountView, string, string][] = [["name", t("Player name"), account.playerName], ["email", t("Email"), account.email], ["password", t("Password"), t("Change it")], ["delete", t("Delete my account"), t("With all my songs")]];
  return (
    <>
      <Head title={t("Account settings")} />
      <ul className={css.rows}>{rows.map(([view, name, value]) => <li key={view}><button type="button" onClick={() => go(view)}><strong>{name}</strong><span>{value}</span></button></li>)}</ul>
      {account.createdAt && <p className={css.small}>{t("On Olympus since {date}", { date: new Date(account.createdAt).toLocaleDateString(t.language === "fr" ? "fr-CA" : "en-GB", { day: "numeric", month: "long", year: "numeric" }) })}</p>}
      <div className={css.after}><Other onClick={() => go("profile")}>{t("Back")}</Other></div>
    </>
  );
}
const Back = ({ go }: { go: Go }) => {
  const t = useT();
  return <Other onClick={() => go("settings")}>{t("Back")}</Other>;
};

const Name = ({ account, go }: { account: Account; go: Go }) => {
  const t = useT();
  return (
  <>
    <Head title={t("Player name")}>{t("The name that is filled in for you when you join a game.")}</Head>
    <Sheet label={t("SAVE")} action={({ name }) => changePlayerName(name)} onDone={() => go("settings")} after={<Back go={go} />}>
      <Field label={t("PLAYER NAME")} name="name" defaultValue={account.playerName} minLength={2} maxLength={16} autoComplete="nickname" spellCheck={false} />
    </Sheet>
  </>
);
};
const Email = ({ to, go }: { to: string; go: Go }) => {
  const t = useT();
  return (
  <>
    <Head title={t("Change your email")}>{t("Both addresses get a message, and both have to agree.")}</Head>
    <Sheet label={t("CHANGE MY EMAIL")} action={({ email, password }) => changeEmail(password, email, to)} onDone={() => go("asked")} after={<Back go={go} />}>
      <EmailField label={t("NEW EMAIL")} />
      <PasswordField label={t("CURRENT PASSWORD")} />
    </Sheet>
  </>
);
};
const Password = ({ account, go }: { account: Account; go: Go }) => {
  const t = useT();
  return (
  <>
    <Head title={t("Change your password")}>{t("You stay signed in here, and are signed out everywhere else.")}</Head>
    <Sheet label={t("SAVE MY PASSWORD")} action={({ password, next }) => changePassword(password, next)} onDone={() => go("settings")} after={<Back go={go} />}>
      <Whose account={account} />
      <PasswordField label={t("CURRENT PASSWORD")} />
      <PasswordField label={t("NEW PASSWORD")} name="next" fresh />
    </Sheet>
  </>
);
};
const Delete = ({ account, go }: { account: Account; go: Go }) => {
  const t = useT();
  return (
  <>
    <Head title={t("Delete your account?")}>{account.songs ? t("Your profile and your songs ({n}) are deleted for good. Nobody can bring them back.", { n: account.songs }) : t("Your profile is deleted for good. Nobody can bring it back.")}</Head>
    <Sheet label={t("DELETE FOR GOOD")} tone="danger" action={({ password }) => deleteAccount(password)} onDone={() => go("gone")} after={<Other onClick={() => go("settings")}>{t("Keep my account")}</Other>}>
      <Whose account={account} />
      <label className={css.sure}><input type="checkbox" required /> <span>{account.songs ? t("I want to delete my account and all my songs") : t("I want to delete my account")}</span></label>
      <PasswordField label={t("CURRENT PASSWORD")} />
    </Sheet>
  </>
);
};
