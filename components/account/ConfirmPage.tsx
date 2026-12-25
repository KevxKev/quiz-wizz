"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { LyreMark } from "@/components/LyreMark";
import { confirmLink, safePlace, savePending, type LinkKind } from "@/lib/account";
import { useT } from "@/lib/language";

import css from "./Account.module.css";
import { NewPassword, Pane } from "./AccountPanel";

const KINDS: Record<LinkKind, { title: string; about: string; label: string; done: string }> = {
  signup: { title: "Confirm your email", about: "One press, and your account is ready.", label: "CONFIRM MY EMAIL", done: "Welcome to Olympus" },
  recovery: { title: "Choose a new password", about: "First show that this message reached you.", label: "GO ON", done: "Your password is saved" },
  email_change: { title: "Change the email", about: "Agree to the new address of your account.", label: "I AGREE", done: "Your new email counts from now on" },
};
const NAMES: Record<string, string> = { "/join": "BACK TO THE GAME", "/entries": "OPEN MY LIBRARY", "/submit": "OPEN THE SCRIPTORIUM" };

/** Where the links in the emails lead. Mail programs open links to look at them, so nothing
    happens before somebody presses the button. */
export function ConfirmPage() {
  const t = useT();
  const [{ kind, token, to }] = useState(() => {
    const asked = new URLSearchParams(window.location.search), type = asked.get("type");
    return { kind: type && Object.hasOwn(KINDS, type) ? type as LinkKind : null, token: asked.get("token_hash") ?? "", to: safePlace(asked.get("to")) };
  });
  const [step, setStep] = useState<"ask" | "password" | "half" | "done">("ask");
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState("");
  // The key does not stay in the address or the history.
  useEffect(() => { window.history.replaceState(null, "", window.location.pathname); }, []);

  const confirm = async () => {
    if (!kind) return;
    setBusy(true);
    const { problem: wrong, half } = await confirmLink(kind, token);
    setBusy(false);
    setProblem(wrong);
    if (wrong) return;
    savePending(null);
    setStep(half ? "half" : kind === "recovery" ? "password" : "done");
  };
  const place = new URL(to, window.location.origin).pathname, usable = kind && token;
  return (
    <main className={css.alone}>
      <Pane>
        <div className={css.view} key={step}>
          {step === "password" ? <NewPassword onDone={() => setStep("done")} /> : (
            <>
              <header>
                <LyreMark />
                <h2>{!usable ? t("This link does not lead anywhere") : step === "done" ? t.any(KINDS[kind].done) : step === "half" ? t("Thank you. One more") : t.any(KINDS[kind].title)}</h2>
                <p>{!usable ? t("Open it again from the message, or enter the code from it instead.") : step === "done" ? t("You are signed in on this device.") : step === "half" ? t("Now open the message at your other address and agree there too.") : t.any(KINDS[kind].about)}</p>
              </header>
              {step === "ask" && usable && <><p className={css.problem} role="alert">{t.any(problem)}</p><button type="button" className={css.main} disabled={busy} onClick={() => void confirm()}>{busy ? t("ONE MOMENT…") : t.any(KINDS[kind].label)}</button></>}
              {(step === "done" || !usable) && <Link href={to} className={css.main}>{t.any(NAMES[place] ?? "TO THE MAIN MENU")}</Link>}
            </>
          )}
        </div>
      </Pane>
    </main>
  );
}
