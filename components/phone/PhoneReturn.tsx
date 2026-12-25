import css from "./Phone.module.css";
import { useT } from "@/lib/language";
import { PhoneButton, PhoneShell, Plate, Waiting } from "./PhoneShell";

export type PhoneReturnProps = { problem?: string; busy?: boolean } & (
  | { step: "taken"; nickname: string; onMe: () => void; onOther: () => void }
  | { step: "already"; nickname: string; onContinue: () => void; onOther: () => void }
  | { step: "waiting"; nickname: string; number: number; onCancel: () => void }
);

/** A name that is already on Olympus: the same player with a new phone, or somebody else? The
    host decides on the TV, by the number that both screens show. */
export function PhoneReturn(props: PhoneReturnProps) {
  const t = useT();
  const { step, nickname, problem = "", busy = false } = props;
  return (
    <PhoneShell place="gate">
      <div className={css.message}>
        <Plate>
          {step === "taken" && <><h1>{t("{name} is already on Olympus", { name: nickname })}</h1><p>{t("Is that you, back after losing the game? The host can let you in again, with your points.")}</p></>}
          {step === "already" && <><h1>{t("You are {name}", { name: nickname })}</h1><p>{t("This phone already plays in this room. For another name, ask the host to remove {name} first.", { name: nickname })}</p></>}
          {step === "waiting" && (
            <div role="status">
              <h1>{t("Tell the host your number")}</h1>
              <strong className={css.token}>{props.number}</strong>
              <p>{t("The host lets you in on the TV, as {name}.", { name: nickname })}</p>
              <Waiting />
            </div>
          )}
        </Plate>
        <p className={css.problem} role="alert">{t.any(problem)}</p>
        {step === "taken" && <><PhoneButton disabled={busy} onClick={props.onMe}>{t("THAT'S ME")}</PhoneButton><PhoneButton kind="stone" disabled={busy} onClick={props.onOther}>{t("USE ANOTHER NAME")}</PhoneButton></>}
        {step === "already" && <><PhoneButton onClick={props.onContinue}>{t("CONTINUE AS {name}", { name: nickname.toUpperCase() })}</PhoneButton><PhoneButton kind="stone" onClick={props.onOther}>{t("BACK")}</PhoneButton></>}
        {step === "waiting" && <PhoneButton kind="stone" onClick={props.onCancel}>{t("CANCEL")}</PhoneButton>}
      </div>
    </PhoneShell>
  );
}
