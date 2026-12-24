import { QualityPicker } from "./QualityPicker";
import css from "./QualityPicker.module.css";
import { SoundPicker } from "./SoundPicker";

/** Sound and graphics, side by side in a corner. */
export function HostSettings({ className = "" }: { className?: string }) {
  return <div className={`${css.settings} ${className}`}><SoundPicker /><QualityPicker /></div>;
}
