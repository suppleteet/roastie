import { useRef, useState } from "react";
import { groups, matchesTags, tagCounts, toggleTag, type Tags } from "@/lib/voiceTags";
import type { Preset } from "@/lib/duplexOptions";
import styles from "./page.module.css";

export default function TagPicker({ voices, selected, apply }: {
  voices: Preset[]; selected: Tags; apply: (next: Tags) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<Tags | null>(null);
  const count = Object.values(selected).flat().length;
  const results = draft ? voices.filter(v => matchesTags(v, draft)).length : 0;
  return <>
    <button aria-haspopup="dialog" className={styles.tagsButton} data-active={count > 0} onClick={() => {
      setDraft(selected);
      dialog.current?.showModal();
    }}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <path d="M1 5h4m5 0h9M1 15h9m5 0h4"/><circle cx="7.5" cy="5" r="2.5"/><circle cx="12.5" cy="15" r="2.5"/>
      </svg>
      Tags{count > 0 && " " + count}
    </button>
    <dialog className={styles.dialog} ref={dialog} aria-label="Voice tags" onClose={() => setDraft(null)}>
      <div className={styles.dialogHeader}>
        <h2>Voice tags</h2>
        <button aria-label="Close without applying" onClick={() => dialog.current?.close()}>×</button>
      </div>
      <p>Choose any tag within a group. Voices must match each group you use.</p>
      {draft && <>
        <div className={styles.tagScroll}>
          {groups.map(group => {
            const options = tagCounts(voices, draft, group);
            if (!options.length) return null;
            return <fieldset key={group}>
              <legend>{group}</legend>
              <div className={styles.chips}>
                {options.map(([label, n]) => {
                  const checked = draft[group]?.includes(label) ?? false;
                  return <button key={label} aria-pressed={checked} disabled={!checked && n === 0}
                    onClick={() => setDraft(toggleTag(draft, group, label))}>
                    {label} <span>{n}</span>
                  </button>;
                })}
              </div>
            </fieldset>;
          })}
          {!voices.length && <p>No voices in this search. Try clearing search or Saved.</p>}
          <p>Tags come from Google’s preset labels and descriptions. Changing the direction leaves these tags unchanged.</p>
        </div>
        <div className={styles.dialogFooter}>
          <button onClick={() => setDraft({})}>Clear tags</button>
          <button onClick={() => { apply(draft); dialog.current?.close(); }}>
            Show {results} {results === 1 ? "voice" : "voices"}
          </button>
        </div>
      </>}
    </dialog>
  </>;
}
