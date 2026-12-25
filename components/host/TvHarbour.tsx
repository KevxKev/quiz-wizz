"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";

import { LanguageSwitch } from "@/components/LanguageSwitch";
import { HarbourContext } from "@/components/phone/PhoneShell";
import phone from "@/components/phone/Phone.module.css";
import { leaveOpening } from "@/lib/opening";
import { useT } from "@/lib/language";
import gate from "./TvGate.module.css";
import css from "./TvHarbour.module.css";
import { TvWorld } from "./TvWorld";

const HARBOUR = { place: "realm", view: "harbour" } as const;

/** Joining on a computer: the harbour of Olympus, where Athena receives the mortals, with the
    great temple beyond. From the main menu the camera flies here. Whoever comes directly sees the
    same view as a picture, so that nobody loads a 3D world only to type a code. */
export function TvHarbour({ crossing, children }: { crossing: boolean; children: ReactNode }) {
  const t = useT();
  useEffect(() => leaveOpening, []);
  return (
    <div className={css.harbour} data-crossing={crossing ? "" : undefined}>
      <TvWorld show={HARBOUR} wait cover={<div className={css.still} aria-hidden />}>
        <div className={css.scrim} aria-hidden />
        <div className={`${phone.phone} ${css.berth}`} data-berth="">
          <HarbourContext value>{children}</HarbourContext>
        </div>
        <Link href="/" className={gate.back}>{t("MAIN MENU")}</Link>
        <LanguageSwitch className={css.language} />
      </TvWorld>
    </div>
  );
}
