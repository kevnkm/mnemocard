import { useEffect, useState } from 'react';

const AGENT_SPINNER_FRAMES = ['·', '✢', '✳', '✶', '✻', '✽'] as const;

/** Status text with a spinning glyph and a shimmer, shown while AI works. */
export function AgentThinkingText({
  text,
  onPrimary = false,
  truncate = false,
}: {
  text: string;
  onPrimary?: boolean;
  /** Cuts long text off with an ellipsis, so a changing status doesn't resize its container. */
  truncate?: boolean;
}) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFrame((f) => (f + 1) % AGENT_SPINNER_FRAMES.length);
    }, 140);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className={`inline-flex items-center gap-1.5 ${truncate ? 'min-w-0 max-w-56' : ''}`}>
      <span aria-hidden="true" className="inline-block w-3 shrink-0 text-center font-mono text-xs leading-none">
        {AGENT_SPINNER_FRAMES[frame]}
      </span>
      <span
        title={truncate ? text : undefined}
        className={`ai-shimmer-text ${onPrimary ? 'ai-shimmer-text-on-primary' : ''} ${truncate ? 'min-w-0 truncate' : ''}`}
      >
        {text}
      </span>
    </span>
  );
}
