import {showError} from "./Snackbar.js";
import styles from '../assets/styles/components/copy-link-field.module.css';

const iconAttrs = `viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"`;
const copyIcon = `<svg ${iconAttrs} data-icon="copy"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const checkIcon = `<svg ${iconAttrs} data-icon="check"><polyline points="20 6 9 17 4 12"/></svg>`;
const copiedResetMs = 3000;

const idAttr = id => id ? ` id="${id}"` : "";

export function drawUrl(exchangeId) {
  return `${location.origin}/draw?id=${exchangeId}`;
}

// Optional ids keep existing selectors working; behavior is scoped by the data-copy-* attributes.
export function copyLinkFieldTemplate(url, {inputId, buttonId, messageId} = {}) {
  return `<div class="${styles.field}" data-copy-link>
    <input type="text"${idAttr(inputId)} data-copy-input aria-label="Exchange link. Click to copy." title="Click to copy" value="${url}" readonly>
    <button type="button" class="${styles.button}"${idAttr(buttonId)} data-copy-button aria-label="Copy link" title="Copy link">${copyIcon}</button>
  </div>
  <p${idAttr(messageId)} class="${styles.message}" data-copy-message role="status"></p>`;
}

function setCopyButton(button, icon, label) {
  button.innerHTML = icon;
  button.setAttribute("aria-label", label);
  button.title = label;
}

// root must contain exactly one copyLinkFieldTemplate().
export function initCopyLinkField(root) {
  const input = root.querySelector("[data-copy-input]");
  const button = root.querySelector("[data-copy-button]");
  const message = root.querySelector("[data-copy-message]");
  let copiedTimer;

  function resetCopied() {
    setCopyButton(button, copyIcon, "Copy link");
    message.textContent = "";
  }

  function showCopied() {
    setCopyButton(button, checkIcon, "Link copied");
    message.textContent = "Link copied to clipboard!";
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(resetCopied, copiedResetMs);
  }

  async function copyLink() {
    input.select(); // Left selected so the link can be copied by hand if the clipboard fails.
    try {
      await navigator.clipboard.writeText(input.value);
      showCopied();
    } catch {
      clearTimeout(copiedTimer);
      resetCopied();
      showError("Couldn't copy the link. Please copy it manually.");
    }
  }

  input.addEventListener("click", copyLink);
  button.addEventListener("click", copyLink);
}
