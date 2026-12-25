/**
 * What an app list opens with in a build that says what the apps' packages
 * declare: the question that leads to the choices, or, once one is made, the
 * sentence the choices add up to. Each choice in the sentence is the control
 * that takes it away, and in the list one more control adds to them. The
 * filter sheet, where the choices themselves are at hand, opens with the same
 * sentence; the choice its page stands for is text there, because the sheet
 * holds only what the page can change.
 */

import type { ComponentChildren } from "preact";
import type { SentencePart } from "../catalog/abilities.ts";
import { Icon } from "./Icon.tsx";

/** What leads to the choices, in the words that stand over them. */
export const QUESTION = "What should the app do?";

interface SentenceProps {
  parts: readonly SentencePart[];
  /** Choices that cannot be taken away here. */
  fixed?: readonly string[];
  onRemove(key: string): void;
  children?: ComponentChildren;
}

function Sentence({ parts, fixed = [], onRemove, children }: SentenceProps) {
  /* The control that was pressed is gone with its choice, or with its whole page; the focus moves to the one that took its place. */
  const remove = (key: string, at: number, inSheet: boolean): void => {
    onRemove(key);
    requestAnimationFrame(() => {
      const lead = document.querySelector<HTMLElement>(inSheet ? "dialog[open] .say" : ".list > .say");
      const controls = lead?.matches("button") ? [lead] : [...lead?.querySelectorAll<HTMLElement>("button") ?? []];
      (controls[Math.min(at, controls.length - 1)] ?? document.getElementById("filter-title"))?.focus({ preventScroll: true });
    });
  };
  const [count, ...rest] = parts;
  let at = -1;
  return (
    <>
      <span role="status">{count?.text}</span>
      {rest.map((part, place) => {
        const { key } = part;
        /* A comma stands with the words it follows, before the mark that takes them away. */
        if (key === undefined) return part.text === ", " ? " " : part.text;
        const comma = rest[place + 1]?.text === ", " && <span>,</span>;
        if (fixed.includes(key)) return <span key={key}>{part.text}{comma}</span>;
        at += 1;
        const index = at;
        return (
          <button key={key} type="button" class="say-part" aria-label={`${part.text}, remove`} onClick={(event) => remove(key, index, event.currentTarget.closest("dialog") !== null)}>
            <span>{part.text}</span>{comma}<Icon name="close" size={16} />
          </button>
        );
      })}
      {children}
    </>
  );
}

export function Lead({ parts, onAsk, onRemove }: { parts: readonly SentencePart[] | null; onAsk(): void; onRemove(key: string): void }) {
  if (!parts) {
    return (
      <button type="button" class="say say-ask" aria-haspopup="dialog" onClick={onAsk}>
        <span>{QUESTION}</span><Icon name="next" size={20} />
      </button>
    );
  }
  return (
    <p class="say">
      <Sentence parts={parts} onRemove={onRemove}>
        {" "}
        <button type="button" class="say-more" aria-haspopup="dialog" aria-label="Add to what the app should do" onClick={onAsk}>
          <span>Add</span>
        </button>
      </Sentence>
    </p>
  );
}

export function PanelLead({ parts, ...choices }: Pick<SentenceProps, "fixed" | "onRemove"> & { parts: readonly SentencePart[] | null }) {
  return <p class="say is-panel">{parts ? <Sentence parts={parts} {...choices} /> : QUESTION}</p>;
}
