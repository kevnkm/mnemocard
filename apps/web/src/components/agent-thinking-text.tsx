import { useEffect, useState } from 'react';

const AGENT_SPINNER_FRAMES = ['·', '✢', '✳', '✶', '✻', '✽'] as const;

/** Status text with a spinning glyph and a shimmer, shown while AI works. */
export function AgentThinkingText({
  text,
  onPrimary = false,
}: {
  text: string;
  onPrimary?: boolean;
}) {
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setFrame((f) => (f + 1) % AGENT_SPINNER_FRAMES.length);
    }, 140);
    return () => window.clearInterval(id);
  }, []);

  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-block w-3 text-center font-mono text-xs leading-none">
        {AGENT_SPINNER_FRAMES[frame]}
      </span>
      <span className={`ai-shimmer-text ${onPrimary ? 'ai-shimmer-text-on-primary' : ''}`}>
        {text}
      </span>
    </span>
  );
}
