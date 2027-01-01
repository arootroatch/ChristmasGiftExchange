export const serverErrorMessage = "Aw shucks! Something went wrong. Don't worry - the developer has been notified.";
export const leftContainerId = "left-container";
export const nameListId = "name-list";
export const participantsId = "participants";

export function selectElement(selector){
    return document.querySelector(selector);
}

export function selectElements(selector){
    return document.querySelectorAll(selector);
}

export function click(selector){
    document.querySelector(selector)?.click();
}

export function addEventListener(selector, event, func) {
    const element = document.querySelector(selector);
    if (element) {
        element.addEventListener(event, func);
    }
}

export function removeEventListener(selector, event, func) {
    document.querySelector(selector)?.removeEventListener(event, func);
}

export function pushHTML(selector, html) {
    document.querySelector(selector).insertAdjacentHTML("beforeend", html);
}

export function unshiftHTML(selector, html) {
    document.querySelector(selector).insertAdjacentHTML("afterbegin", html);
}

export function setLoadingState(selector) {
    const btn = document.querySelector(selector);
    btn.dataset.originalText = btn.textContent;
    // Disabling the focused button drops focus, so remember to give it back.
    if (document.activeElement === btn) btn.dataset.hadFocus = "true";
    btn.innerHTML = '<div class="spinner" role="img" aria-label="Loading"></div>';
    btn.disabled = true;
}

export function clearLoadingState(selector) {
    const btn = document.querySelector(selector);
    btn.textContent = btn.dataset.originalText || "";
    delete btn.dataset.originalText;
    btn.disabled = false;
    if (btn.dataset.hadFocus && document.activeElement === document.body) btn.focus();
    delete btn.dataset.hadFocus;
}

export function isMobileDevice(userAgent = navigator.userAgent) {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
}

export function addKeybinding(handler) {
    if (!isMobileDevice()) {
        window.addEventListener("keyup", handler);
    }
}

export function removeKeybinding(handler) {
    window.removeEventListener("keyup", handler);
}

export function escape(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
}

export function escapeAttr(str) {
    return str.replace(/&/g, "&amp;").replace(/'/g, "&#39;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function apiFetch(url, {method, body, onSuccess, onError, fallbackMessage = "Something went wrong. Please try again."} = {}) {
    try {
        const response = await fetch(url, {
            method,
            ...(body && {headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)}),
        });
        if (response.status >= 500) {
            onError(serverErrorMessage);
            return;
        }
        if (!response.ok) {
            let errorMessage;
            try { errorMessage = (await response.json()).error; } catch {}
            onError(errorMessage || fallbackMessage);
            return;
        }
        const data = await response.json();
        onSuccess(data);
    } catch (error) {
        onError(serverErrorMessage);
    }
}

// Deleting re-renders the list, so focus the delete button that took its place, or the fallback once the list is empty.
export function focusNextDeleteButton(list, deletedIndex, fallbackSelector) {
    const buttons = [...list.querySelectorAll(".delete-btn")];
    (buttons[deletedIndex] ?? buttons.at(-1) ?? selectElement(fallbackSelector))?.focus();
}
