import { ImagePlus, RotateCcw, Trash2 } from 'lucide-react';
import Avatar from './Avatar';
import defaultLogo from '@/assets/logo.svg';
import defaultLoginImage from '@/assets/login_illustration.png';
import { usePreferences } from '@/context/preferences';
import { useState } from 'react';
import { useImagePicker } from '@/hooks/useImagePicker';
import { useLoginImage, useProfilePhoto, useSiteLogo } from '@/hooks/useProfilePhoto';
import {
  removeLoginImage,
  removeProfilePhoto,
  removeSiteLogo,
  setLoginImage,
  setProfilePhoto,
  setSiteLogo,
} from '@/services/photoService';
import { toCover, toLogo } from '@/utils/image';
import { useAvatarCropper } from '@/hooks/useAvatarCropper';
import './ImageUploaders.css';

// Ảnh đại diện
export function AvatarUploader({ extension, name, hidePreview = false }) {
  const { t } = usePreferences();
  const photo = useProfilePhoto(extension);
  const [removeError, setRemoveError] = useState('');
  const cropper = useAvatarCropper();
  const picker = useImagePicker(cropper.process, (dataUrl) => setProfilePhoto(extension, dataUrl));
  const remove = () => {
    setRemoveError('');
    removeProfilePhoto(extension).catch(() => setRemoveError('upload.errorSave'));
  };

  return (
    <div className={`uploader-row ${hidePreview ? 'no-preview' : ''}`}>
      {!hidePreview && <Avatar name={name} src={photo} size={72} className="uploader-avatar" />}
      <div className="uploader-body">
        <span className="uploader-title">{t('upload.avatarTitle')}</span>
        <div className="uploader-actions">
          <button type="button" className="secondary-btn" onClick={picker.open} disabled={picker.busy || !extension}>
            <ImagePlus size={16} /> {photo ? t('upload.change') : t('upload.upload')}
          </button>
          {photo && (
            <button type="button" className="uploader-remove" onClick={remove}>
              <Trash2 size={15} /> {t('upload.remove')}
            </button>
          )}
        </div>
        {(picker.errorKey || removeError) && (
          <span className="uploader-error">{t(picker.errorKey || removeError)}</span>
        )}
      </div>
      {picker.input}
      {cropper.dialog}
    </div>
  );
}

// Logo trang
export function LogoUploader() {
  const { t } = usePreferences();
  const logo = useSiteLogo();
  const [removeError, setRemoveError] = useState('');
  const picker = useImagePicker(
    (file) => toLogo(file),
    (dataUrl) => setSiteLogo(dataUrl)
  );
  const restore = () => {
    setRemoveError('');
    removeSiteLogo().catch((err) => setRemoveError(err?.status === 403 ? 'upload.errorForbidden' : 'upload.errorSave'));
  };

  return (
    <div className="uploader-row">
      <span className="uploader-logo-preview">
        <img src={logo || defaultLogo} alt="" />
      </span>
      <div className="uploader-body">
        <span className="uploader-title">{t('upload.logoTitle')}</span>
        <div className="uploader-actions">
          <button type="button" className="secondary-btn" onClick={picker.open} disabled={picker.busy}>
            <ImagePlus size={16} /> {logo ? t('upload.change') : t('upload.upload')}
          </button>
          {logo && (
            <button type="button" className="uploader-remove" onClick={restore}>
              <RotateCcw size={15} /> {t('upload.restoreLogo')}
            </button>
          )}
        </div>
        {(picker.errorKey || removeError) && (
          <span className="uploader-error">{t(picker.errorKey || removeError)}</span>
        )}
      </div>
      {picker.input}
    </div>
  );
}

const LOGIN_IMAGES = {
  background: { title: 'upload.loginBackgroundTitle', hint: 'upload.loginBackgroundHint', size: [1920, 1080] },
  side: {
    title: 'upload.loginSideTitle',
    hint: 'upload.loginSideHint',
    size: [900, 1200],
    fallback: defaultLoginImage,
  },
};

export function LoginImageUploader({ slot }) {
  const { t } = usePreferences();
  const { title, hint, size, fallback } = LOGIN_IMAGES[slot];
  const image = useLoginImage(slot);
  const [removeError, setRemoveError] = useState('');
  const picker = useImagePicker(
    (file) => toCover(file, ...size),
    (dataUrl) => setLoginImage(slot, dataUrl)
  );
  const restore = () => {
    setRemoveError('');
    removeLoginImage(slot).catch((err) =>
      setRemoveError(err?.status === 403 ? 'upload.errorForbidden' : 'upload.errorSave')
    );
  };

  return (
    <div className="uploader-row">
      <span className="uploader-image-preview">{(image || fallback) && <img src={image || fallback} alt="" />}</span>
      <div className="uploader-body">
        <span className="uploader-title">{t(title)}</span>
        <span className="uploader-hint">{t(hint)}</span>
        <div className="uploader-actions">
          <button type="button" className="secondary-btn" onClick={picker.open} disabled={picker.busy}>
            <ImagePlus size={16} /> {image ? t('upload.change') : t('upload.upload')}
          </button>
          {image && (
            <button type="button" className="uploader-remove" onClick={restore}>
              <RotateCcw size={15} /> {t('upload.restoreImage')}
            </button>
          )}
        </div>
        {(picker.errorKey || removeError) && (
          <span className="uploader-error">{t(picker.errorKey || removeError)}</span>
        )}
      </div>
      {picker.input}
    </div>
  );
}
