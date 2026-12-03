export const SOCIAL_TYPES = [
  { id: 'facebook', label: 'Facebook' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'zalo', label: 'Zalo' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'other', label: '' },
];

// Tên hiện bên cạnh icon
export function socialLabel(social) {
  if (social.label) return social.label;
  const known = SOCIAL_TYPES.find((x) => x.id === social.type)?.label;
  if (known) return known;
  try {
    return new URL(social.url).hostname.replace(/^www\./, '');
  } catch {
    return social.url;
  }
}
