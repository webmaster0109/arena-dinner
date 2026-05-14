import { ExternalLink, Trash2, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { useNotification } from '../../context/NotificationContext';
import { uploadsApi } from '../../lib/api';
import { Button } from './Button';
import { Input } from './Input';

interface ImageUploadFieldProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  folder: string;
  hint?: string;
  disabled?: boolean;
  previewClassName?: string;
  compact?: boolean;
  compactStackActions?: boolean;
}

export function ImageUploadField({
  label,
  value,
  onChange,
  folder,
  hint,
  disabled = false,
  previewClassName = 'w-full h-36 object-cover rounded-xl border border-arena-border bg-arena-surface',
  compact = false,
  compactStackActions = false,
}: ImageUploadFieldProps) {
  const { notify } = useNotification();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      notify('warning', 'Invalid file', 'Please choose an image file.');
      return;
    }

    setUploading(true);
    try {
      const uploaded = await uploadsApi.uploadImage(file, { folder });
      onChange(uploaded.url);
      notify(
        'success',
        'Image uploaded',
        uploaded.was_resized
          ? 'Image was resized on the server to keep it under 1MB.'
          : 'Image uploaded successfully.'
      );
    } catch (error) {
      notify('warning', 'Upload failed', error instanceof Error ? error.message : 'Unable to upload image.');
    } finally {
      setUploading(false);
    }
  };

  const actionButtons = (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        size={compact ? 'xs' : 'sm'}
        variant="secondary"
        icon={<Upload size={15} />}
        loading={uploading}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="normal-case tracking-normal"
      >
        {value ? 'Replace Image' : 'Upload Image'}
      </Button>

      {value ? (
        <Button
          type="button"
          size={compact ? 'xs' : 'sm'}
          variant="ghost"
          icon={<Trash2 size={14} />}
          disabled={disabled || uploading}
          onClick={() => onChange('')}
          className="normal-case tracking-normal"
        >
          Remove
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/x-icon,image/vnd.microsoft.icon"
        className="hidden"
        onChange={handleFileChange}
        disabled={disabled || uploading}
      />

      {compact ? (
        <div className="rounded-xl border border-arena-border bg-arena-bg/60 p-4 space-y-3">
          <div>
            <p className="text-sm font-semibold text-white">{label}</p>
            <p className="text-xs text-slate-400 mt-1">
              {hint ?? 'Upload image via ImageKit. Files above 1MB are resized server-side.'}
            </p>
          </div>

          <div className="rounded-lg border border-arena-border/80 bg-arena-surface/40 px-3 py-2.5 flex items-start justify-between gap-3">
            <p className="text-xs text-slate-300 break-all leading-5">
              {value || 'No image uploaded yet'}
            </p>
            {value ? (
              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:text-cyan-200 transition-colors whitespace-nowrap mt-0.5"
              >
                Open
                <ExternalLink size={12} />
              </a>
            ) : null}
          </div>

          <div
            className={`rounded-lg border border-arena-border/80 bg-arena-surface/40 p-3 ${
              compactStackActions ? 'space-y-3' : 'flex flex-col sm:flex-row sm:items-center gap-3'
            }`}
          >
            {value ? (
              <img src={value} alt={label} className={previewClassName} loading="lazy" decoding="async" />
            ) : (
              <div className="w-16 h-16 rounded-lg border border-dashed border-arena-border flex items-center justify-center text-[11px] text-slate-500">
                No image
              </div>
            )}
            {compactStackActions ? <div>{actionButtons}</div> : actionButtons}
          </div>
        </div>
      ) : (
        <>
          <Input
            label={label}
            value={value}
            readOnly
            placeholder="No image uploaded yet"
            hint={hint ?? 'Upload image via ImageKit. Files above 1MB are resized server-side.'}
          />

          <div className="flex flex-wrap items-center gap-2">
            {actionButtons}
            {value ? (
              <a
                href={value}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:text-cyan-200 transition-colors"
              >
                Open
                <ExternalLink size={12} />
              </a>
            ) : null}
          </div>

          {value ? <img src={value} alt={label} className={previewClassName} loading="lazy" decoding="async" /> : null}
        </>
      )}
    </div>
  );
}
