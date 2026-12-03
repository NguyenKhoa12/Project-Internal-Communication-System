import {
  ChevronsUp,
  CircleAlert,
  FileText,
  FolderOpen,
  GraduationCap,
  IdCard,
  Image as ImageIcon,
  KeyRound,
  MessageSquareMore,
  PhoneCall,
  Stamp,
  X,
} from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import { formatFileSize } from '@/utils/format';
import './SupportDesk.css';

const GROUP_ICONS = {
  account: KeyRound,
  academic: GraduationCap,
  personal: IdCard,
  call: PhoneCall,
  approval: Stamp,
  other: MessageSquareMore,
};

export function GroupIcon({ groupId, size = 18 }) {
  const Icon = GROUP_ICONS[groupId] || FolderOpen;
  return <Icon size={size} aria-hidden="true" />;
}

export function RequestStatus({ status }) {
  const { t } = usePreferences();
  return <span className={`rq-status ${status}`}>{t(`req.status.${status}`)}</span>;
}

// Mức ưu tiên
export function RequestPriority({ priority }) {
  const { t } = usePreferences();
  return (
    <span className={`rq-priority ${priority}`}>
      {priority === 'high' && <ChevronsUp size={14} aria-hidden="true" />}
      {priority === 'urgent' && <CircleAlert size={14} aria-hidden="true" />}
      {t(`req.priority.${priority}`)}
    </span>
  );
}

// Mã yêu cầu dạng phím số
export function RequestCode({ code }) {
  return <span className="keycap rq-code">{code}</span>;
}

// Tệp đã chọn, chưa gửi
export function PendingFiles({ files, onRemove, disabled }) {
  const { t } = usePreferences();
  if (!files.length) return null;
  return (
    <ul className="rq-pending-files">
      {files.map((file, index) => (
        <li key={`${file.name}-${file.size}-${file.lastModified}`} className="rq-file-chip">
          {file.type?.startsWith('image/') ? (
            <ImageIcon size={15} aria-hidden="true" />
          ) : (
            <FileText size={15} aria-hidden="true" />
          )}
          <span className="rq-file-name" title={file.name}>
            {file.name}
          </span>
          <span className="rq-file-size">{formatFileSize(file.size)}</span>
          <button
            type="button"
            className="rq-file-remove"
            onClick={() => onRemove(index)}
            disabled={disabled}
            title={t('req.fileRemove')}
            aria-label={`${t('req.fileRemove')}: ${file.name}`}
          >
            <X size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}
