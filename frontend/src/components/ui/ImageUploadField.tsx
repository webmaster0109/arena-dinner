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
}

export function ImageUploadField({
  label,
  value,
  onChange,
  folder,
  hint,
  disabled = false,
  previewClassName = 'w-full h-36 object-cover rounded-xl border border-arena-border bg-arena-surface',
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

  return (
    <div className="space-y-2">
      <Input
        label={label}
        value={value}
        readOnly
        placeholder="No image uploaded yet"
        hint={hint ?? 'Upload image via ImageKit. Files above 1MB are resized server-side.'}
      />

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/x-icon,image/vnd.microsoft.icon"
          className="hidden"
          onChange={handleFileChange}
          disabled={disabled || uploading}
        />

        <Button
          type="button"
          size="sm"
          variant="secondary"
          icon={<Upload size={15} />}
          loading={uploading}
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          {value ? 'Replace Image' : 'Upload Image'}
        </Button>

        {value ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon={<Trash2 size={14} />}
              disabled={disabled || uploading}
              onClick={() => onChange('')}
            >
              Remove
            </Button>

            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:text-cyan-200 transition-colors"
            >
              Open
              <ExternalLink size={12} />
            </a>
          </>
        ) : null}
      </div>

      {value ? <img src={value} alt={label} className={previewClassName} loading="lazy" decoding="async" /> : null}
    </div>
  );
}
