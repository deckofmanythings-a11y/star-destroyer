// Small DOM helpers shared by the screens.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }

let toastT = 0;
export function toast(msg) {
  const t = document.getElementById('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200);
}
// locked = true: clicking the backdrop does not close it (naming a ship, a battle report).
export function modal(box, locked = false) {
  const m = document.getElementById('modal'); m.innerHTML = ''; m.append(box); m.hidden = false;
  m.onclick = locked ? null : (e) => { if (e.target === m) closeModal(); };
}
export function closeModal() { const m = document.getElementById('modal'); m.hidden = true; m.innerHTML = ''; }

export function timeLeft(until, now = Date.now()) {
  const ms = Math.max(0, until - now); const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  return ms <= 0 ? 'ready' : h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
export const credits = (n) => Number(n).toLocaleString();
