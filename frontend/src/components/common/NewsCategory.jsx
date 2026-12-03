import { GraduationCap, Megaphone, PartyPopper, TriangleAlert } from 'lucide-react';
import { useNotificationImage } from '@/hooks/useNotificationImage';
import { getCategoryLabel } from '@/utils/labels';
import './NewsCategory.css';

const ICONS = {
  general: Megaphone,
  academic: GraduationCap,
  event: PartyPopper,
  urgent: TriangleAlert,
};

// Chuyên mục mặc định
function normalizeCategory(category) {
  return ICONS[category] ? category : 'general';
}

// Nhãn chuyên mục
export function CategoryTag({ category }) {
  const id = normalizeCategory(category);
  return <span className={`news-cat cat-${id}`}>{getCategoryLabel(id)}</span>;
}

// Icon chuyên mục
export function CategoryIconBadge({ category, size = 36 }) {
  const id = normalizeCategory(category);
  const Icon = ICONS[id];
  return (
    <span className={`cat-icon cat-${id}`} style={{ width: size, height: size }}>
      <Icon size={Math.round(size * 0.48)} />
    </span>
  );
}

// Ảnh bìa bài viết
export function NewsCover({ category, large = false, notification = null }) {
  const image = useNotificationImage(notification);
  const id = normalizeCategory(category);
  const Icon = ICONS[id];
  if (image) {
    return (
      <span className="news-cover has-image">
        <img src={image} alt="" />
      </span>
    );
  }
  return (
    <span className={`news-cover cat-${id}`}>
      <Icon size={large ? 48 : 32} />
    </span>
  );
}
