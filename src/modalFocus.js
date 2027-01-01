// Call right after a modal is added to the page, so keyboard and screen reader users land in it.
// Without focusOn, focus goes to the modal itself, so its text is read before its buttons.
export function focusModal(modal, {focusOn, label} = {}) {
  modal.setAttribute("role", "dialog");
  modal.tabIndex = -1;
  nameModal(modal, label);
  (focusOn ? modal.querySelector(focusOn) : modal).focus();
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
