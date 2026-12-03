'use client';

import { Camera, Loader2, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { toast } from 'sonner';

import { UserAvatar } from '@/components/app/user-avatar';
import { Button } from '@/components/ui/button';
import { ALLOWED_AVATAR_TYPES, MAX_AVATAR_SIZE } from '@/features/attachments/api';

export function AvatarControl({
  name,
  src,
  canEdit = true,
  busy = false,
  onUpload,
  onRemove,
  label = 'avatar',
}: {
  name: string;
  src?: string | null;
  canEdit?: boolean;
  busy?: boolean;
  onUpload: (file: File) => void;
  onRemove?: () => void;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (file: File | undefined) => {
    if (!file) {
      return;
    }

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      toast.error('Choose a JPEG, PNG, or WebP image.');
      return;
    }

    if (file.size > MAX_AVATAR_SIZE) {
      toast.error('Choose an image up to 2 MB.');
      return;
    }

    onUpload(file);
  };

  return (
    <div className="flex items-center gap-3">
      <UserAvatar name={name} src={src} size="lg" />
      {canEdit ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label={`Upload ${label}`}
            onChange={(event) => {
              handleFileChange(event.target.files?.[0]);
              event.target.value = '';
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="rounded-lg"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? (
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="size-3" aria-hidden="true" />
            )}
            {src ? 'Change photo' : 'Upload photo'}
          </Button>
          {src && onRemove ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="rounded-lg text-muted-foreground hover:text-destructive"
              disabled={busy}
              aria-label={`Remove ${label}`}
              onClick={onRemove}
            >
              <Trash2 className="size-3" aria-hidden="true" />
              Remove
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
