'use strict';

/**
 * Document look & feel. A company picks a layout ("design"), two colours and
 * a typeface in Settings → Company → Document design; every printed document
 * (quotations, invoices, RA bills, letters, receipts…) then uses it. A single
 * document can override the layout.
 */

const DESIGNS = [
  { key: 'classic', name: 'Classic', description: 'Letterhead with a coloured rule, title on the right' },
  { key: 'modern', name: 'Modern', description: 'Full-colour header band and solid table header' },
  { key: 'bold', name: 'Bold', description: 'Colour side stripe, large title, highlighted total' },
  { key: 'minimal', name: 'Minimal', description: 'Black and white with thin lines; colour only on the title' },
  { key: 'elegant', name: 'Elegant', description: 'Centred letterhead, serif type and double rules' },
  { key: 'corporate', name: 'Corporate', description: 'Title box, striped rows and shaded sections' },
];

const PALETTES = [
  { key: 'amber', name: 'Amber', primary: '#CC6E02', heading: '#4A2700' },
  { key: 'navy', name: 'Navy', primary: '#1D4ED8', heading: '#0F1E46' },
  { key: 'green', name: 'Forest', primary: '#15803D', heading: '#14361F' },
  { key: 'maroon', name: 'Maroon', primary: '#9F1239', heading: '#4C0519' },
  { key: 'teal', name: 'Teal', primary: '#0F766E', heading: '#123B38' },
  { key: 'charcoal', name: 'Charcoal', primary: '#374151', heading: '#111827' },
  { key: 'purple', name: 'Purple', primary: '#6D28D9', heading: '#2E1065' },
  { key: 'red', name: 'Brick', primary: '#B91C1C', heading: '#450A0A' },
];

const FONTS = [
  { key: 'sans', name: 'Clean (sans-serif)', css: "'Segoe UI', 'Helvetica Neue', Arial, sans-serif" },
  { key: 'serif', name: 'Traditional (serif)', css: "Georgia, 'Times New Roman', serif" },
  { key: 'humanist', name: 'Friendly', css: "'Trebuchet MS', Verdana, 'Segoe UI', sans-serif" },
];

const DEFAULTS = { design: 'classic', primaryColor: '#CC6E02', headingColor: '#4A2700', font: 'sans' };

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
function normHex(v, fallback) {
  const m = HEX.exec(String(v || '').trim());
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return `#${h.toUpperCase()}`;
}
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (arr) => `#${arr.map((n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
// Mix a colour with white (t > 0) – used for light tints of the brand colour.
const tint = (hex, t) => toHex(rgb(hex).map((c) => c + (255 - c) * t));
// Text colour that reads on top of the given background.
function onColor(hex) {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#FFFFFF';
}

/** Resolve the effective design from saved branding plus an optional per-document override. */
function resolveDesign(branding = {}, override) {
  const keyOk = (k) => DESIGNS.some((d) => d.key === k);
  const design = keyOk(override) ? override : keyOk(branding.design) ? branding.design : DEFAULTS.design;
  const primary = normHex(branding.primaryColor, DEFAULTS.primaryColor);
  const heading = normHex(branding.headingColor, DEFAULTS.headingColor);
  const font = FONTS.find((f) => f.key === branding.font) || FONTS.find((f) => f.key === (design === 'elegant' ? 'serif' : 'sans'));
  return { design, primary, heading, font };
}

// Shared rules, written against CSS variables so every design re-colours them.
const BASE = `
  *{box-sizing:border-box}
  html,body{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:var(--font);color:#1f2937;margin:0;padding:32px;font-size:12.5px;line-height:1.55;background:#fff}
  .doc{max-width:820px;margin:0 auto;position:relative}
  .brand{display:flex;gap:14px;align-items:center}
  .brand img{max-height:64px;max-width:170px;object-fit:contain}
  .cname{font-size:19px;font-weight:700;color:var(--d)}
  .muted{color:#6b7280;font-size:11.5px;line-height:1.5}
  .title-wrap h1{margin:0;font-size:20px;letter-spacing:.8px;color:var(--p);text-transform:uppercase}
  .title-wrap .copy{font-size:10px;color:#6b7280;text-transform:uppercase;letter-spacing:.6px}
  .title-wrap .meta{margin-top:6px;font-size:12px;color:#374151}
  h3{margin:16px 0 4px;color:var(--d)}
  h4{margin:14px 0 4px;font-size:11.5px;text-transform:uppercase;letter-spacing:.5px;color:var(--p)}
  p{margin:5px 0}
  ol.clauses{padding-left:18px;margin:6px 0}ol.clauses li{margin:6px 0}ol.clauses li b{color:var(--d)}
  .parties{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:16px 0}
  .box{border:1px solid var(--line);border-radius:6px;padding:9px 11px}
  .box h4{margin-top:0}
  table.items{width:100%;border-collapse:collapse;margin:12px 0;font-size:12px}
  table.items th{background:var(--t1);color:var(--d);text-align:left;padding:6px 8px;font-size:10.5px;text-transform:uppercase;letter-spacing:.3px;border:1px solid var(--line)}
  table.items td{padding:6px 8px;border:1px solid var(--line2);vertical-align:top}
  table.items tfoot td{font-weight:700;background:var(--t0)}
  .r,table.items th.r{text-align:right;white-space:nowrap}.c,table.items th.c{text-align:center}
  .totals{margin-left:auto;width:330px;margin-top:8px}
  .totals div{display:flex;justify-content:space-between;padding:3px 0}
  .totals .sub{border-top:1px dashed var(--line);margin-top:3px;padding-top:5px;font-weight:600}
  .totals .grand{border-top:2px solid var(--p);margin-top:6px;padding-top:7px;font-size:15px;font-weight:700;color:var(--d)}
  .words{margin:8px 0 0;font-size:12px}
  table.kv{border-collapse:collapse;margin:8px 0;width:100%}
  table.kv td{padding:4px 6px;border-bottom:1px solid var(--line2);vertical-align:top}
  table.kv td:first-child{color:#6b7280;width:42%}
  .note,.terms{margin-top:14px;font-size:11.5px;color:#374151}
  .terms{border-top:1px solid var(--line2);padding-top:8px}
  .bank{margin-top:14px;max-width:420px;flex:1}
  .bank-wrap{display:flex;gap:18px;align-items:flex-end;justify-content:space-between;flex-wrap:wrap}
  .upi{display:flex;gap:10px;align-items:center;border:1px solid var(--line);border-radius:10px;padding:8px 12px 8px 8px;margin-top:14px;break-inside:avoid}
  .upi-t{font-size:11px;color:#4b5563;line-height:1.5}.upi-t b{color:var(--d);font-size:12.5px}
  .freeform{white-space:pre-wrap;margin-top:12px}
  .declare{margin-top:12px;font-size:11px;color:#4b5563;border:1px dashed var(--line);padding:6px 9px;border-radius:5px}
  .sigs{display:flex;justify-content:space-between;gap:28px;margin-top:52px}
  .sig{flex:1;text-align:center}
  .sig img{max-height:56px;margin-bottom:2px}
  .sigline{border-top:1px solid #9ca3af;padding-top:5px;font-size:11.5px;color:#374151;margin-top:34px}
  .foot{margin-top:24px;border-top:1px solid var(--line2);padding-top:7px;text-align:center;color:#9ca3af;font-size:10.5px}
  @media print{body{padding:0}.doc{max-width:none}}
`;

// Per-design overrides.
const DESIGN_CSS = {
  classic: `
  .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;border-bottom:3px solid var(--p);padding-bottom:14px}
  .title-wrap{text-align:right;min-width:200px}
  `,
  modern: `
  .top{display:flex;justify-content:space-between;align-items:center;gap:16px;background:var(--p);color:var(--on);margin:-32px -32px 18px;padding:24px 32px;border-radius:0 0 14px 14px}
  .top .cname{color:var(--on)} .top .muted{color:var(--on);opacity:.85}
  .top .brand img{background:#fff;border-radius:8px;padding:5px}
  .title-wrap{text-align:right;min-width:200px}
  .title-wrap h1{color:var(--on);font-size:24px;letter-spacing:1.5px}
  .title-wrap .copy,.title-wrap .meta{color:var(--on);opacity:.9}
  table.items{border-radius:8px;overflow:hidden}
  table.items th{background:var(--p);color:var(--on);border-color:var(--p)}
  table.items td{border-left:0;border-right:0}
  .box{border:0;background:var(--t0);border-radius:10px}
  .totals .grand{border:0;background:var(--t1);border-radius:8px;padding:8px 10px}
  @media print{.top{margin:0 0 18px;border-radius:12px}}
  `,
  bold: `
  .doc{border-left:10px solid var(--p);padding-left:26px}
  .top{display:flex;flex-direction:column-reverse;gap:14px;padding-bottom:12px;border-bottom:1px solid var(--line)}
  .title-wrap{display:flex;justify-content:space-between;align-items:flex-end;gap:16px}
  .title-wrap h1{font-size:34px;letter-spacing:-.5px;color:var(--d);line-height:1}
  .title-wrap .copy{order:3}
  .brand{justify-content:space-between}
  table.items th{background:var(--d);color:var(--on-d);border-color:var(--d)}
  h4{color:var(--d);border-bottom:2px solid var(--p);display:table;padding-bottom:1px}
  .totals .grand{border:0;background:var(--p);color:var(--on);padding:9px 12px;border-radius:4px;font-size:16px}
  `,
  minimal: `
  body{color:#111827}
  .top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;padding-bottom:22px;margin-bottom:6px}
  .brand{order:2;text-align:right;flex-direction:row-reverse}
  .cname{color:#111827;font-size:15px;letter-spacing:.3px}
  .title-wrap{order:1;text-align:left}
  .title-wrap h1{font-size:26px;font-weight:300;letter-spacing:4px}
  .title-wrap .meta div{display:inline-block;margin:0 14px 0 0}
  h3,h4,ol.clauses li b{color:#111827}
  table.items th{background:transparent;color:#111827;border:0;border-bottom:1.5px solid #111827;padding-left:0}
  table.items td{border:0;border-bottom:1px solid #e5e7eb;padding-left:0}
  table.items tfoot td{background:transparent;border-top:1.5px solid #111827}
  .box{border:0;border-top:1px solid #e5e7eb;border-radius:0;padding:8px 0}
  .totals .grand{border-top:1.5px solid #111827;color:#111827}
  .totals .sub{border-top-color:#e5e7eb}
  `,
  elegant: `
  .top{text-align:center;border-bottom:4px double var(--p);padding-bottom:14px;margin-bottom:6px}
  .brand{flex-direction:column;gap:6px}
  .cname{font-size:22px;letter-spacing:3px;text-transform:uppercase;font-weight:600}
  .title-wrap{margin-top:14px}
  .title-wrap h1{font-size:17px;letter-spacing:5px;font-weight:600}
  .title-wrap .meta div{display:inline-block;margin:0 9px}
  h4{text-align:left;letter-spacing:1.5px;font-weight:600}
  table.items th{background:transparent;border:0;border-top:1px solid var(--p);border-bottom:1px solid var(--p);color:var(--d)}
  table.items td{border:0;border-bottom:1px solid var(--line2)}
  .box{border-radius:0;border-color:var(--line)}
  .totals .grand{border-top:3px double var(--p)}
  .sigline{border-top-style:dotted}
  `,
  corporate: `
  .top{display:flex;justify-content:space-between;align-items:stretch;gap:16px;padding-bottom:16px;border-bottom:1px solid var(--line)}
  .title-wrap{background:var(--d);color:var(--on-d);padding:14px 18px;border-radius:6px;text-align:right;min-width:230px}
  .title-wrap h1{color:var(--on-d);font-size:19px}
  .title-wrap .copy,.title-wrap .meta{color:var(--on-d);opacity:.85}
  .title-wrap .meta div{display:block;margin:2px 0 0}
  h4{border-left:3px solid var(--p);padding-left:7px;color:var(--d)}
  .box{border:0;background:var(--t0);border-radius:4px}
  table.items th{background:var(--t1);border:0;border-bottom:2px solid var(--p)}
  table.items td{border:0;border-bottom:1px solid var(--line2)}
  table.items tbody tr:nth-child(even) td{background:var(--t0)}
  .totals{background:var(--t0);padding:8px 12px;border-radius:6px}
  `,
};

function designCss(d) {
  const vars = `:root{--p:${d.primary};--d:${d.heading};--on:${onColor(d.primary)};--on-d:${onColor(d.heading)};--t0:${tint(d.primary, 0.95)};--t1:${tint(d.primary, 0.88)};--line:${tint(d.primary, 0.72)};--line2:${tint(d.primary, 0.86)};--font:${d.font.css}}`;
  return `${vars}${BASE}${DESIGN_CSS[d.design] || DESIGN_CSS.classic}`;
}

/** Options exposed to the Settings screen. */
function catalog() {
  return { designs: DESIGNS, palettes: PALETTES, fonts: FONTS.map(({ key, name }) => ({ key, name })), defaults: DEFAULTS };
}

module.exports = { DESIGNS, PALETTES, FONTS, DEFAULTS, resolveDesign, designCss, catalog, normHex };
