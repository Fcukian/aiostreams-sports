import React from 'react';
import { CachedImage } from '@/components/cached-image';

/** A channel's logo, or `fallback` where it has none that loads. */
export function ChannelLogo({
  src,
  fallback = null,
}: {
  src: string | null | undefined;
  fallback?: React.ReactNode;
}) {
  const [failed, setFailed] = React.useState<string>();
  if (!src || src === failed) return fallback;
  return (
    <CachedImage
      src={src}
      alt=""
      onError={() => setFailed(src)}
      className="h-full w-full object-contain p-1"
    />
  );
}
