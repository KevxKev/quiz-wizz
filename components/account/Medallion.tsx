"use client";

import { useState } from "react";

import { readPending, useAccount } from "@/lib/account";
import { useT } from "@/lib/language";

import css from "./Account.module.css";
import { AccountPanel } from "./AccountPanel";

/** A small coin in a corner of the main menu: whoever wants signs in, everybody else overlooks it. */
export function Medallion() {
  const account = useAccount();
  const [open, setOpen] = useState(false);
  const t = useT();
  if (account === undefined) return null;
  const label = account ? account.playerName : readPending() ? t("ENTER YOUR CODE") : t("SIGN IN");
  return (
    <div className={css.medallion}>
      <button type="button" data-known={account ? "" : undefined} aria-label={account ? t("Your account: {name}", { name: account.playerName }) : label} onClick={() => setOpen(true)}>
        <span>{label}</span>
        <i aria-hidden>{account?.playerName ? account.playerName.charAt(0).toUpperCase() : <svg viewBox="0 0 24 24"><circle cx="12" cy="8.2" r="4.1" /><path d="M4.4 20.4c.7-4.3 3.6-6.4 7.6-6.4s6.9 2.1 7.6 6.4" /></svg>}</i>
      </button>
      {open && <AccountPanel to="/" onClose={() => setOpen(false)} />}
    </div>
  );
}
