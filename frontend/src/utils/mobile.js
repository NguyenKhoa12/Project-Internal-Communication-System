export const MOBILE_QUERY = '(max-width: 768px)';

export function isMobile() {
  return window.matchMedia(MOBILE_QUERY).matches;
}
