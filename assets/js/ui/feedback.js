export function createFeedback({ window, document }) {
  let toastTimer = null;

  function showToast(message) {
    const toast = document.getElementById('toast-notification');
    const text = document.getElementById('toast-text');
    if (!toast || !text) return;
    text.textContent = message;
    toast.classList?.remove?.('hidden');
    if (typeof toast.showPopover === 'function') {
      try {
        if (toast.matches?.(':popover-open')) toast.hidePopover?.();
        toast.showPopover();
      } catch {}
    }
    if (toastTimer != null && typeof window.clearTimeout === 'function') {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      toastTimer = null;
      if (typeof toast.hidePopover === 'function') {
        try {
          toast.hidePopover();
        } catch {}
      }
      toast.classList?.add?.('hidden');
    }, 3200);
  }

  function triggerBlobDownload(blob, filename) {
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => window.URL.revokeObjectURL(url), 1000);
  }

  return { showToast, triggerBlobDownload };
}
