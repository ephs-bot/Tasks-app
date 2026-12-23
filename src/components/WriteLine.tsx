"use client";

import { useLayoutEffect, useRef, useState } from "react";

export function WriteLine(props: { id: string; label: string; placeholder: string; go: string; busy?: boolean; onType: () => void; onSay: (text: string) => void }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  // Older browsers can't grow a text box to fit its words on their own.
  useLayoutEffect(() => {
    if (!box.current || CSS.supports("field-sizing", "content")) return;
    box.current.style.height = "auto";
    box.current.style.height = `${box.current.scrollHeight}px`;
  }, [text]);
  const say = () => {
    if (!text.trim() || props.busy) return;
    props.onSay(text.trim());
    setText("");
  };
  return (
    <div className="write">
      <label htmlFor={props.id} className="sr">
        {props.label}
      </label>
      <textarea
        ref={box}
        id={props.id}
        rows={1}
        autoComplete="off"
        value={text}
        placeholder={props.placeholder}
        onChange={(e) => {
          setText(e.target.value);
          props.onType();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            say();
          }
        }}
      />
      <button onClick={say} aria-label={props.go} disabled={props.busy}>
        <svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M1 7h15M10.5 1.5 16 7l-5.5 5.5" />
        </svg>
      </button>
    </div>
  );
}
