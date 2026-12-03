import { useRef, useState } from 'react';
import { MAX_IMAGE_BYTES } from '@/utils/image';

// Lỗi khi lưu ảnh lên server
function saveErrorKey(err) {
  if (err?.status === 403) return 'upload.errorForbidden';
  if (err?.code === 'network') return 'upload.errorNetwork';
  if (err?.status) return 'upload.errorSave';
  return 'upload.errorRead';
}

// Chọn ảnh
export function useImagePicker(process, save) {
  const inputRef = useRef(null);
  const [errorKey, setErrorKey] = useState('');
  const [busy, setBusy] = useState(false);

  const onChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorKey('upload.errorType');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setErrorKey('upload.errorSize');
      return;
    }
    setBusy(true);
    setErrorKey('');
    try {
      await save(await process(file));
    } catch (err) {
      if (err?.name !== 'AbortError') setErrorKey(saveErrorKey(err));
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    errorKey,
    open: () => inputRef.current?.click(),
    input: <input ref={inputRef} type="file" accept="image/*" hidden onChange={onChange} />,
  };
}
