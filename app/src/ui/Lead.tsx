/**
 * What an app list opens with in a build that says what the apps' packages
 * declare: the question that leads to the choices, or, once one is made, the
 * sentence the choices add up to. In the list each choice in the sentence is
 * the control that takes it away, and one more adds to them; in the filter
 * sheet, where the choices themselves are at hand, the sentence is text.
 */

import { useRef } from "preact/hooks";
import type { SentencePart } from "../catalog/abilities.ts";
import { Icon } from "./Icon.tsx";
import { Tip } from "./Tip.tsx";

const QUESTION = "What should the app do?";

export function Lead({ parts, onAsk, onRemove }: { parts: readonly SentencePart[] | null; onAsk(): void; onRemove(key: string): void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  if (!parts) {
    return (
      <button type="button" class="say say-ask" aria-haspopup="dialog" onClick={onAsk}>
        <span>{QUESTION}</span><Icon name="next" size={20} />
      </button>
    );
  }
  /* The control that was pressed is gone with its choice; the focus moves to the one that took its place. */
  const remove = (key: string, at: number): void => {
    onRemove(key);
    requestAnimationFrame(() => {
      const controls = [...(ref.current ?? document.querySelector(".list"))?.querySelectorAll<HTMLElement>(".say-part, .say-more, .say-ask") ?? []];
      controls[Math.min(at, controls.length - 1)]?.focus({ preventScroll: true });
    });
  };
  const [count, ...rest] = parts;
  let at = -1;
  return (
    <p class="say" ref={ref}>
      <span role="status">{count?.text}</span>
      {rest.map((part, place) => {
        const { key } = part;
        /* A comma stands with the words it follows, before the mark that takes them away. */
        if (key === undefined) return part.text === ", " ? " " : part.text;
        at += 1;
        const index = at;
        return (
          <button key={key} type="button" class="say-part" aria-label={`${part.text}, remove`} onClick={() => remove(key, index)}>
            <span>{part.text}</span>{rest[place + 1]?.text === ", " && <span>,</span>}<Icon name="close" size={14} />
          </button>
        );
      })}
      {" "}
      <button type="button" class="say-more" aria-haspopup="dialog" aria-label="Add to what the app should do" onClick={onAsk}>
        <Icon name="import" size={24} /><Tip text="Add" />
      </button>
    </p>
  );
}

export function PanelLead({ parts }: { parts: readonly SentencePart[] | null }) {
  return <p class="say is-text" role="status">{parts ? parts.map((part) => (part.key ? <b>{part.text}</b> : part.text)) : QUESTION}</p>;
}
