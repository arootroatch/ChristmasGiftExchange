import btnStyles from '../../assets/styles/dashboard/components/buttons.module.css';
import authGateStyles from '../../assets/styles/dashboard/components/auth-gate.module.css';
import modalStyles from '../../assets/styles/dashboard/components/modal.module.css';
import {apiFetch, selectElement, addEventListener} from '../utils.js';
import {closeModal, focusModal} from '../modalFocus.js';
import * as snackbar from '../Snackbar.js';
import * as cookieBanner from '../CookieBanner.js';
import {authGateTemplate, initAuthGate} from '../authGate.js';
import {loadSession, clearSession} from '../session.js';
import * as viewAsBanner from '../ViewAsBanner.js';
import * as announcementBanner from '../AnnouncementBanner.js';
import {menuButtonTemplate, sectionFromPath, sidebarNavItemsTemplate, sectionContainersTemplate, initSidebarNav} from '../sidebarNav.js';
import {setUserData, setRecipientData, isDirty, dashboardEvents, DashboardEvents} from './state.js';
import * as recipientCard from './components/RecipientCard.js';
import * as wishlistSection from './components/WishlistSection.js';
import * as contactSection from './components/ContactSection.js';
import * as reuseSection from './components/ReuseSection.js';
import * as organizedSection from './components/OrganizedSection.js';

const SECTIONS = ['recipient', 'organized', 'wishlist', 'contact', 'reuse'];
const LABELS = {recipient: 'Your Recipient', organized: 'Exchanges You Organized', wishlist: 'Your Wishlist', contact: 'Contact Info', reuse: 'Reuse Exchange'};

function dashboardLayout(userName) {
  return `
    <div class="hamburger-bar">
      ${menuButtonTemplate}
      <span class="dashboard-welcome"><strong>${userName}'s</strong> Dashboard</span>
      <a class="hamburger-logout" id="hamburger-logout" href="#">Log out</a>
    </div>
    <div class="sidebar-backdrop" id="sidebar-backdrop"></div>
    <div class="dashboard-layout">
      <nav class="dashboard-sidebar" id="dashboard-sidebar">
        <a class="sidebar-title" href="/"><img src="/favicon-32x32.png" alt="" width="24" height="24"> Gift Exchange Generator</a>
        <div class="sidebar-welcome"><strong>${userName}'s</strong> Dashboard</div>
        <div class="sidebar-nav">
          ${sidebarNavItemsTemplate(SECTIONS, LABELS, defaultSection(), '/dashboard')}
          <a class="sidebar-back" href="/">Back to Exchange Generator</a>
        </div>
        <a class="sidebar-logout" id="sidebar-logout" href="#">Log out</a>
      </nav>
      <main class="dashboard-main">
        ${sectionContainersTemplate(SECTIONS, defaultSection())}
      </main>
    </div>`;
}

function defaultSection() {
  return sectionFromPath(SECTIONS, 'recipient');
}

function initNavigation() {
  initSidebarNav({
    sections: SECTIONS,
    basePath: '/dashboard',
    fallback: 'recipient',
    guard: (proceed) => isDirty() ? showUnsavedModal(proceed) : proceed(),
  });
}

function showUnsavedModal(onLeave) {
  selectElement('#unsaved-modal')?.remove();

  const modal = document.createElement('div');
  modal.id = 'unsaved-modal';
  modal.className = modalStyles.backdrop;
  modal.innerHTML = `
    <div class="${modalStyles.dialog}">
      <h3>Unsaved Changes</h3>
      <p>You have unsaved wishlist changes. Do you want to leave without saving?</p>
      <div class="${modalStyles.actions}">
        <button class="${btnStyles.button}" id="modal-cancel">Stay</button>
        <button class="${btnStyles.button} ${btnStyles.modalLeave}" id="modal-leave">Leave</button>
      </div>
    </div>`;
  document.body.appendChild(modal);

  const dialog = modal.querySelector(`.${modalStyles.dialog}`);
  const close = () => {
    closeModal(dialog);
    modal.remove();
  };
  addEventListener('#modal-cancel', 'click', close);
  addEventListener('#modal-leave', 'click', () => {
    close();
    onLeave();
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) close();
  });
  focusModal(dialog, {label: "Unsaved Changes", onEscape: close});
}

function initBeforeUnloadGuard() {
  window.addEventListener('beforeunload', (e) => {
    if (isDirty()) e.preventDefault();
  });
}

function initLogout() {
  const handler = async (e) => {
    e.preventDefault();
    await fetch("/.netlify/functions/api-auth-logout-post", {method: "POST"});
    clearSession();
    window.location.reload();
  };
  addEventListener('#sidebar-logout', 'click', handler);
  addEventListener('#hamburger-logout', 'click', handler);
}

function initDashboard() {
  initNavigation();
  initBeforeUnloadGuard();
  initLogout();
  recipientCard.init();
  wishlistSection.init();
  contactSection.init();
  organizedSection.init();
  reuseSection.init();
}

function showAuthGate() {
  const content = selectElement('#dashboard-content');
  content.innerHTML = `<main>${authGateTemplate({heading: 'Verify Your Email', buttonClass: btnStyles.button, gateClass: `${authGateStyles.authGate} card-slide-slow`})}</main>`;
  initAuthGate({
    onSuccess: () => {
      content.innerHTML = '<div class="spinner-container"><div class="spinner"></div></div>';
      loadData();
    },
    onError: (msg) => snackbar.showError(msg),
  });
}

async function loadData() {
  const content = selectElement('#dashboard-content');
  try {
    const data = await loadSession();
    viewAsBanner.init();
    if (!data) {
      showAuthGate();
      return;
    }
    content.innerHTML = dashboardLayout(data.name);
    initDashboard();
    setUserData(data);
    loadRecipient();
  } catch {
    snackbar.showError('Something went wrong. Please try again.');
  }
}

function loadRecipient() {
  apiFetch('/.netlify/functions/api-recipient-get', {
    method: 'GET',
    onSuccess: (data) => setRecipientData(data),
    onError: () => {
      dashboardEvents.emit(DashboardEvents.RECIPIENT_LOADED, {recipientName: null});
    },
  });
}

export function main() {
  announcementBanner.init();
  document.body.style.opacity = '1';
  snackbar.init();
  cookieBanner.init();
  loadData();
}
