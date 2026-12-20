import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { fileToPosterDataUrl } from '../../utils/posterImage';

interface Props {
  onImage: (dataUrl: string, file: File) => void;
  label?: string;
  multiple?: boolean;
  process?: (file: File) => Promise<string>;
}

export function PosterUpload({ onImage, label = 'Upload image', multiple = false, process = fileToPosterDataUrl }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of Array.from(files)) onImage(await process(file), file);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="flex items-center gap-1.5 text-xs bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-gray-200 rounded px-2 py-1.5 transition-colors"
      >
        <Upload size={11} />
        {busy ? 'Processing…' : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple={multiple}
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      {error && <p className="text-red-400 text-xs mt-1">{error}</p>}
    </div>
  );
}
