import { Trans } from '@lingui/react/macro';
import React from 'react';
import { Button } from '@aiostreams/ui/button';

/** Asks for the next screen as the end of a list nears. */
export function ListEnd({ onNear }: { onNear(): void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const near = React.useRef(onNear);
  near.current = onNear;
  React.useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && near.current(),
      { rootMargin: '800px' }
    );
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, []);
  return <div ref={ref} className="h-px" />;
}

/** In place of a list with nothing to show, and why where that is known. */
export function NothingHere({
  text,
  reason,
  onRetry,
}: {
  text: React.ReactNode;
  reason?: string;
  onRetry(): void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-[--muted]">{text}</p>
      {reason && <p className="text-sm text-[--muted]">{reason}</p>}
      <Button intent="gray-outline" className="rounded-full" onClick={onRetry}>
        <Trans>Try again</Trans>
      </Button>
    </div>
  );
}
