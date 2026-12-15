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

