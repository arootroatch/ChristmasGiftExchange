const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';
const openers = new WeakMap();
let openModals = [];

// Call right after a modal is added to the page, so keyboard and screen reader users land in it.
// Without focusOn, focus goes to the modal itself, so its text is read before its buttons.
// onEscape should do what the modal's own dismiss button does; leave it out if there isn't one.
// There's no aria-modal because VoiceOver would then ignore the snackbar, which is outside the modal.
export function focusModal(modal, {focusOn, label, onEscape} = {}) {
  openers.set(modal, document.activeElement);
  modal.setAttribute("role", "dialog");
  modal.tabIndex = -1;
  nameModal(modal, label);
  listenForKeys(modal, onEscape);
  (focusOn ? modal.querySelector(focusOn) : modal).focus();
}

export function closeModal(modal) {
  modal.remove();
  openers.get(modal)?.focus();
}

function nameModal(modal, label) {
  if (label) {
    modal.setAttribute("aria-label", label);
    return;
  }
  const heading = modal.querySelector("h2, h3");
  heading.id ||= `${modal.id}-title`;
  modal.setAttribute("aria-labelledby", heading.id);
}

function listenForKeys(modal, onEscape) {
  const page = modal.ownerDocument;
  openModals.push(modal);

  function handleKeydown(event) {
    openModals = openModals.filter(open => open.isConnected);
    if (!modal.isConnected) {
      page.removeEventListener("keydown", handleKeydown);
      return;
    }
    if (openModals.at(-1) !== modal) return;
    if (event.key === "Escape") onEscape?.();
    if (event.key === "Tab") keepTabInside(modal, event);
  }

  page.addEventListener("keydown", handleKeydown);
}

// Focus falls back to the body when the focused control is disabled or removed.
function keepTabInside(modal, event) {
  const controls = [...modal.querySelectorAll(focusableSelector)].filter(isVisible);
  const active = modal.ownerDocument.activeElement;
  const isLost = active === modal.ownerDocument.body;
  const isLeavingStart = event.shiftKey && (isLost || active === modal || active === controls[0]);
  const isLeavingEnd = !event.shiftKey && (isLost || active === controls.at(-1));
  if (!isLeavingStart && !isLeavingEnd) return;
  event.preventDefault();
  (isLeavingStart ? controls.at(-1) : controls[0])?.focus();
}

function isVisible(element) {
  return element.checkVisibility?.() ?? true;
}
