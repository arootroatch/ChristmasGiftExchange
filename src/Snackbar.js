import styles from '../assets/styles/components/snackbar.module.css';

const errorDuration = 20000;
const successDuration = 5000;
const fadeDuration = 500;

let region;
let bar;
let timers = [];
let focusedBefore;

// Screen readers only announce changes to a live region that was already on the page, so it's added up front.
export function init() {
  if (!bar || !document.contains(bar)) {
    region = document.createElement('div');
    region.setAttribute("aria-live", "polite");
    region.innerHTML = `<div id="snackbar" class="${styles.snackbar} hidden"><span></span><button type="button" class="${styles.dismiss}" aria-label="Dismiss message"></button></div>`;
    bar = region.firstElementChild;
    bar.querySelector("button").addEventListener("click", dismiss);
    document.body.appendChild(region);
  }
  const snackbarError = sessionStorage.getItem("snackbarError");
  if (snackbarError) {
    sessionStorage.removeItem("snackbarError");
    showError(snackbarError);
  }
}

export function showError(message) {
  region.setAttribute("aria-live", "assertive");
  bar.style.color = "#fff";
  bar.style.border = "1px solid rgba(200, 60, 60, 0.4)";
  bar.style.background = "rgba(140, 30, 30, 0.9)";
  showMessage(message, errorDuration);
}

export function showSuccess(message) {
  region.setAttribute("aria-live", "polite");
  bar.style.color = "#fff";
  bar.style.border = "1px solid rgba(44, 184, 24, 0.4)";
  bar.style.background = "rgba(25, 140, 10, 0.9)";
  showMessage(message, successDuration);
}

function showMessage(message, duration) {
  timers.forEach(clearTimeout);
  focusedBefore = document.activeElement;
  bar.querySelector("span").textContent = message;
  bar.classList.remove("hidden", "hide");
  bar.classList.add("show");

  timers = [
    setTimeout(() => bar.classList.add("hide"), duration),
    setTimeout(hide, duration + fadeDuration),
  ];
}

function hide() {
  bar.classList.replace("show", "hidden");
  bar.classList.remove("hide");
}

function dismiss() {
  timers.forEach(clearTimeout);
  hide();
  focusedBefore?.focus();
}
