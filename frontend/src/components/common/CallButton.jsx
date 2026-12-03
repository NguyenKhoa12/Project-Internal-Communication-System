import { Phone } from 'lucide-react';
import { usePreferences } from '@/context/preferences';
import { useQuickCall } from '@/hooks/useQuickCall';
import './CallButton.css';

// Nút gọi nhanh
export default function CallButton({ extension, label, iconOnly = false, keycap = false }) {
  const { t } = usePreferences();
  const { available, onCall } = useQuickCall();
  if (!extension) return <span className="call-link-empty">—</span>;

  const cleanNumber = String(extension).replace(/[^\d+]/g, '');
  const text = label || extension;
  const textEl = iconOnly ? null : <span className={keycap ? 'keycap' : undefined}>{text}</span>;

  if (!available) {
    return (
      <span className="call-link disabled" title={t('call.disabled')}>
        <Phone size={16} />
        {textEl}
      </span>
    );
  }

  return (
    <a
      href={`tel:${cleanNumber}`}
      onClick={(e) => onCall(e, cleanNumber, text)}
      className="call-link"
      title={t('call.callTo', { target: text })}
    >
      <Phone size={16} />
      {textEl}
    </a>
  );
}
