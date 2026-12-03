import { useProfilePhoto } from '@/hooks/useProfilePhoto';
import './Avatar.css';

// Ảnh mặc định khi chưa có ảnh đại diện
function DefaultAvatar() {
  return (
    <svg className="ui-avatar-default" viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="15.5" r="7.5" />
      <path d="M4.5 40c0-8.6 6.9-14.6 15.5-14.6S35.5 31.4 35.5 40z" />
    </svg>
  );
}

// Ảnh đại diện
export default function Avatar({ extension, src, size = 36, online, className = '' }) {
  const savedPhoto = useProfilePhoto(extension);
  const photo = src || savedPhoto;
  return (
    <span
      className={`ui-avatar ${photo ? 'has-photo' : ''} ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {photo ? <img className="ui-avatar-img" src={photo} alt="" /> : <DefaultAvatar />}
      {online !== undefined && <span className={`ui-avatar-online ${online ? '' : 'off'}`} />}
    </span>
  );
}
