import { LanguagePicker } from "./LanguagePicker";
import { QualityPicker } from "./QualityPicker";
import css from "./QualityPicker.module.css";
import { SoundPicker } from "./SoundPicker";

/** Sound, graphics and language, in two rows in a corner, where the signs of the main menu leave room. */
export function HostSettings({ className = "" }: { className?: string }) {
  return <div className={`${css.settings} ${className}`}><QualityPicker /><SoundPicker /><LanguagePicker /></div>;
}
