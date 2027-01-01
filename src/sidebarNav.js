import {selectElement, selectElements} from './utils.js';

export function sectionFromPath(sections, fallback) {
  const segment = window.location.pathname.split('/').filter(Boolean).pop();
  return sections.includes(segment) ? segment : fallback;
}

export const menuButtonTemplate =
  '<button class="hamburger-btn" id="hamburger-btn" aria-label="Menu" aria-controls="dashboard-sidebar" aria-expanded="false">&#9776;</button>';

export function sidebarNavItemsTemplate(sections, labels, activeSection, basePath) {
  return sections.map(s => {
    const active = s === activeSection;
    return `<a class="nav-item${active ? ' active' : ''}" href="${basePath}/${s}" data-section="${s}"${active ? ' aria-current="page"' : ''}>${labels[s]}</a>`;
  }).join('');
}

export function sectionContainersTemplate(sections, activeSection) {
  return sections.map(s =>
    `<div class="dashboard-section" id="section-${s}"${s !== activeSection ? ' hidden' : ''}></div>`
  ).join('');
}

export function showSection(sections, sectionId) {
  sections.forEach(s => {
    selectElement(`#section-${s}`).hidden = s !== sectionId;
  });
  selectElements('.nav-item').forEach(item => {
    const active = item.dataset.section === sectionId;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
}

function setSidebarOpen(open) {
  selectElement('#dashboard-sidebar').classList.toggle('open', open);
  selectElement('#sidebar-backdrop').classList.toggle('open', open);
  selectElement('#hamburger-btn').setAttribute('aria-expanded', String(open));
}

function isSidebarOpen() {
  return selectElement('#dashboard-sidebar').classList.contains('open');
}

// The mobile menu is hidden once closed, which would drop the focus of whatever was inside it.
function closeSidebar() {
  if (!isSidebarOpen()) return;
  const hadFocus = selectElement('#dashboard-sidebar').contains(document.activeElement);
  setSidebarOpen(false);
  if (hadFocus) selectElement('#hamburger-btn').focus();
}

function opensElsewhere(event) {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
}

/**
 * Wires nav clicks, hamburger/backdrop toggling, pushState and popstate.
 * guard(proceed) optionally intercepts click navigation (e.g. unsaved-changes modal).
 * onShow(sectionId) runs whenever a section becomes visible.
 */
export function initSidebarNav({sections, basePath, fallback, guard, onShow = () => {}}) {
  const show = (sectionId) => {
    showSection(sections, sectionId);
    onShow(sectionId);
  };

  const go = (sectionId) => {
    show(sectionId);
    try {
      window.history.pushState(null, '', `${basePath}/${sectionId}`);
    } catch {
      // history.pushState may not be available in all environments
    }
    closeSidebar();
  };

  selectElements('.nav-item').forEach(item => {
    item.addEventListener('click', (event) => {
      if (opensElsewhere(event)) return;
      event.preventDefault();
      const sectionId = item.dataset.section;
      if (guard) guard(() => go(sectionId));
      else go(sectionId);
    });
  });

  selectElement('#hamburger-btn').addEventListener('click', () => setSidebarOpen(!isSidebarOpen()));
  selectElement('#sidebar-backdrop').addEventListener('click', closeSidebar);
  selectElement('#dashboard-sidebar').addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSidebar();
  });

  window.addEventListener('popstate', () => show(sectionFromPath(sections, fallback)));

  onShow(sectionFromPath(sections, fallback));
}
