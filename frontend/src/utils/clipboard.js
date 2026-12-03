// Sao chép văn bản vào clipboard
export async function copyText(text, targetElement = null) {
  if (navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {}
  }

  try {
    if (targetElement) {
      if (typeof targetElement.select === 'function') {
        targetElement.focus?.();
        targetElement.select();
      } else {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(targetElement);
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
    } else {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '50%';
      textarea.style.left = '50%';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      setTimeout(() => {
        try {
          textarea.remove();
        } catch {}
      }, 5000);
    }
  } catch {}

  return false;
}
