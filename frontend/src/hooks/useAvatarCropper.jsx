import { useCallback, useState } from 'react';
import AvatarCropDialog from '@/components/common/AvatarCropper';

// Bước chỉnh ảnh cho useImagePicker
export function useAvatarCropper() {
  const [job, setJob] = useState(null);

  const process = useCallback(
    (file) => new Promise((resolve, reject) => setJob({ url: URL.createObjectURL(file), resolve, reject })),
    []
  );

  const finish = (settle) => {
    URL.revokeObjectURL(job.url);
    setJob(null);
    settle();
  };

  const dialog = job ? (
    <AvatarCropDialog
      key={job.url}
      src={job.url}
      onCancel={() => finish(() => job.reject(new DOMException('cancelled', 'AbortError')))}
      onConfirm={(dataUrl) => finish(() => job.resolve(dataUrl))}
      onError={(err) => finish(() => job.reject(err))}
    />
  ) : null;

  return { process, dialog };
}
