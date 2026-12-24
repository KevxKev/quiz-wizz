import css from "./Phone.module.css";
import { PhoneButton, PhoneShell, Plate, Waiting } from "./PhoneShell";

export type PhoneReturnProps = { problem?: string; busy?: boolean } & (
  | { step: "taken"; nickname: string; onMe: () => void; onOther: () => void }
  | { step: "already"; nickname: string; onContinue: () => void; onOther: () => void }
  | { step: "waiting"; nickname: string; number: number; onCancel: () => void }
);

/** A name that is already on Olympus: the same player with a new phone, or somebody else? The
    host decides on the TV, by the number that both screens show. */
export function PhoneReturn(props: PhoneReturnProps) {
  const { step, nickname, problem = "", busy = false } = props;
  return (
    <PhoneShell place="gate">
      <div className={css.message}>
        <Plate>
          {step === "taken" && <><h1>{nickname} is already on Olympus</h1><p>Is that you, back after losing the game? The host can let you in again, with your points.</p></>}
          {step === "already" && <><h1>You are {nickname}</h1><p>This phone already plays in this room. For another name, ask the host to remove {nickname} first.</p></>}
          {step === "waiting" && (
            <div role="status">
              <h1>Tell the host your number</h1>
              <strong className={css.token}>{props.number}</strong>
              <p>The host lets you in on the TV, as {nickname}.</p>
              <Waiting />
            </div>
          )}
        </Plate>
        <p className={css.problem} role="alert">{problem}</p>
        {step === "taken" && <><PhoneButton disabled={busy} onClick={props.onMe}>THAT&apos;S ME</PhoneButton><PhoneButton kind="stone" disabled={busy} onClick={props.onOther}>USE ANOTHER NAME</PhoneButton></>}
        {step === "already" && <><PhoneButton onClick={props.onContinue}>CONTINUE AS {nickname.toUpperCase()}</PhoneButton><PhoneButton kind="stone" onClick={props.onOther}>BACK</PhoneButton></>}
        {step === "waiting" && <PhoneButton kind="stone" onClick={props.onCancel}>CANCEL</PhoneButton>}
      </div>
    </PhoneShell>
  );
}
