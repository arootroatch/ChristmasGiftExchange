import {selectElement, escape, escapeAttr} from '../../utils.js';
import {loadMyExchanges} from '../myExchanges.js';
import {copyLinkFieldTemplate, initCopyLinkField, drawUrl} from '../../CopyLinkField.js';
import styles from '../../../assets/styles/dashboard/components/organized.module.css';

export function init() {
  const navItem = selectElement('.nav-item[data-section="organized"]');
  if (navItem) navItem.hidden = true;
  const container = selectElement('#section-organized');
  container.innerHTML = '<div class="spinner-container"><div class="spinner"></div></div>';

  loadOrganized(container, navItem);
}

async function loadOrganized(container, navItem) {
  try {
    const exchanges = await loadMyExchanges();
    renderOrganized(container, navItem, exchanges.filter(ex => ex.isOrganizer));
  } catch (error) {
    container.innerHTML = `<p class="empty-state">${escape(error.message || 'Failed to load exchanges')}</p>`;
  }
}

function renderOrganized(container, navItem, organized) {
  if (organized.length === 0) {
    container.innerHTML = '<p class="empty-state">You haven\'t organized any exchanges yet.</p>';
    return;
  }
  container.innerHTML = organized.map(cardTemplate).join('');
  attachListeners(container);
  if (navItem) navItem.hidden = false;
}

function attachListeners(container) {
  container.querySelectorAll('.reveal-btn').forEach(btn => {
    btn.addEventListener('click', () => reveal(btn));
  });
  container.querySelectorAll('[data-share-link]').forEach(initCopyLinkField);
}

function reveal(btn) {
  const row = btn.closest(`.${styles.row}`);
  row.querySelectorAll(`.${styles.blurred}`).forEach(el => {
    el.classList.remove(styles.blurred);
    el.removeAttribute('aria-hidden');
  });
  btn.remove();
  const recipient = row.querySelector(`.${styles.recipient}`);
  recipient.tabIndex = -1;
  recipient.focus();
}

function modeLabel(exchange) {
  if (exchange.isLinkMode) return 'Link draw';
  if (exchange.isSecretSanta) return 'Secret Santa';
  return 'Gift exchange';
}

function cardTemplate(exchange) {
  return `
    <div class="${styles.card} card-slide">
      <h3>${new Date(exchange.createdAt).toLocaleDateString()}<span class="${styles.mode}">${modeLabel(exchange)}</span></h3>
      ${exchange.isLinkMode ? shareLinkTemplate(exchange) : ''}
      <div class="${styles.header}" aria-hidden="true"><span>Giver</span><span></span><span>Recipient</span></div>
      <ul class="${styles.rows}">${exchange.results.map(r => rowTemplate(exchange, r)).join('')}</ul>
    </div>`;
}

function shareLinkTemplate(exchange) {
  return `<div class="${styles.shareLink}" data-share-link>
        <p class="${styles.shareLabel}">Share link: send this to anyone who still needs to draw.</p>
        ${copyLinkFieldTemplate(drawUrl(exchange.exchangeId))}
      </div>`;
}

// A blurred name is still readable by screen readers unless it's hidden from them too.
function secretAttrs(className, isBlurred) {
  return isBlurred ? `class="${className} ${styles.blurred}" aria-hidden="true"` : `class="${className}"`;
}

function revealButton(giverName) {
  return `<button type="button" class="${styles.revealButton} reveal-btn" aria-label="Reveal who ${escapeAttr(giverName)} is giving to">Reveal</button>`;
}

function recipientTemplate(result) {
  if (result.hasDrawn === false) return `<span class="${styles.pending}">hasn't drawn yet</span>`;
  return escape(result.recipientName);
}

function rowTemplate(exchange, result) {
  // Results-only exchanges were emailed in full to the organizer, so there's no surprise left to protect.
  const isSecret = exchange.isLinkMode || (exchange.isSecretSanta && !exchange.isResultsOnly);
  const blurRecipient = isSecret && result.hasDrawn !== false;
  const showEmails = !exchange.isLinkMode && !exchange.isResultsOnly;
  const giverEmail = showEmails
    ? `<span class="${styles.email}">${escape(result.giverEmail)}</span>`
    : '';
  const recipientEmail = showEmails
    ? `<span ${secretAttrs(styles.email, blurRecipient)}>${escape(result.recipientEmail)}</span>`
    : '';
  return `
    <li class="${styles.row}">
      <div class="${styles.giverCell}">
        <div class="${styles.nameLine}">
          <span class="${styles.giver}">${escape(result.giverName)}</span>
        </div>
        ${giverEmail}
      </div>
      <span class="${styles.arrow}" role="img" aria-label="gives to">→</span>
      <div class="${styles.recipientCell}">
        <div class="${styles.nameLine}">
          ${blurRecipient ? revealButton(result.giverName) : ''}
          <span ${secretAttrs(styles.recipient, blurRecipient)}>${recipientTemplate(result)}</span>
        </div>
        ${recipientEmail}
      </div>
    </li>`;
}
