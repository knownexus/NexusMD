// A dialog, palette or menu that is showing owns the keyboard. One left open in a screen that is hidden (another Git tab, or
// any screen the shell keeps open behind this one) does not count, nor does output docked at a side.
const displayed = el => {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (getComputedStyle(n).display === 'none') return false
  return true
}

export const overlayOpen = (selector = '[role="dialog"]:not([data-mode="docked"]), [aria-modal="true"], [role="menu"]') => [...document.querySelectorAll(selector)].some(displayed)
