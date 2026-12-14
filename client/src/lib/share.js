// WhatsApp sharing helpers (wa.me links work on phones and WhatsApp Web, free, no API key).

// Indian 10-digit numbers get the 91 country code; other numbers are used as typed.
export function waNumber(phone) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!d) return '';
  return d.length === 10 ? `91${d}` : d;
}

export function waUrl(phone, text) {
  const n = waNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

// Opens WhatsApp in a new tab. Call `prepare()` inside the click handler and
// `go(url)` after any await, so pop-up blockers allow it.
export function waWindow() {
  const w = window.open('about:blank', '_blank');
  return {
    go(url) { if (w) w.location.href = url; else window.location.href = url; },
    close() { try { w?.close(); } catch { /* ignore */ } },
  };
}
