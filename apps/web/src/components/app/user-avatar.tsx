'use client';

import { useState } from 'react';

import { resolveAssetUrl } from '@/lib/api-client';
import { getInitials } from '@/lib/conversation';
import { cn } from '@/lib/utils';

const sizeClasses = {
  sm: 'size-8 text-[0.65rem]',
  md: 'size-10 text-xs',
  lg: 'size-12 text-sm',
} as const;

export function UserAvatar({
  name,
  src,
  size = 'md',
  className,
  online,
}: {
  name: string;
  src?: string | null;
  size?: keyof typeof sizeClasses;
  className?: string;
  online?: boolean;
}) {
  const resolved = resolveAssetUrl(src);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(resolved) && failedSrc !== resolved;

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-foreground',
        sizeClasses[size],
        className,
      )}
    >
      {showImage && resolved ? (
        // biome-ignore lint/performance/noImgElement: dynamic avatar asset URL
        <img
          src={resolved}
          alt=""
          onError={() => setFailedSrc(resolved)}
          className="size-full rounded-full object-cover"
        />
      ) : (
        getInitials(name) || '?'
      )}
      {typeof online === 'boolean' ? (
        <span
          className={cn(
            'absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full ring-2 ring-background',
            online ? 'bg-presence-online' : 'bg-muted-foreground/35',
          )}
        />
      ) : null}
    </span>
  );
}
