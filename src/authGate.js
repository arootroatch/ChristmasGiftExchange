import {apiFetch, setLoadingState, clearLoadingState, selectElement, addEventListener} from "./utils.js";
import {setSessionUser} from "./session.js";

export function authGateTemplate({heading, intro = '', showName, buttonClass = 'button', gateClass = ''} = {}) {
    return `
        <div id="auth-gate" class="${gateClass}">
            <h2>${heading || "Verify Your Email"}</h2>
            ${intro}
            <form id="auth-email-step" novalidate>
                ${showName ? '<label>Your name<input type="text" id="auth-name" required></label>' : ''}
                <label>Your email<input type="email" id="auth-email" required></label>
                <button id="auth-send-code" class="${buttonClass}">Send Verification Code</button>
            </form>
            <form id="auth-code-step" style="display: none;" novalidate>
                <p>Check your email for a verification code</p>
                <label>Verification code<input type="text" id="auth-code" inputmode="numeric" maxlength="8" required></label>
                <button id="auth-verify-code" class="${buttonClass}">Verify</button>
            </form>
        </div>`;
}

export function initAuthGate({onSuccess, onError, showName} = {}) {
    addEventListener("#auth-email-step", "submit", (event) => {
        event.preventDefault();
        const email = selectElement("#auth-email").value.trim();
        if (!email) return;
        if (showName && !selectElement("#auth-name").value.trim()) {
            (onError || (() => {}))("Please enter your name");
            return;
        }
        setLoadingState("#auth-send-code");
        apiFetch("/.netlify/functions/api-auth-code-post", {
            method: "POST",
            body: {email, ...(showName && {createIfMissing: true})},
            onSuccess: () => {
                clearLoadingState("#auth-send-code");
                selectElement("#auth-email-step").style.display = "none";
                selectElement("#auth-code-step").style.display = "";
                selectElement("#auth-code").focus();
            },
            onError: (...args) => {
                clearLoadingState("#auth-send-code");
                (onError || (() => {}))(...args);
            },
        });
    });

    addEventListener("#auth-code-step", "submit", (event) => {
        event.preventDefault();
        const email = selectElement("#auth-email").value.trim();
        const code = selectElement("#auth-code").value.trim();
        const name = showName ? selectElement("#auth-name")?.value.trim() : undefined;
        if (!code) return;
        setLoadingState("#auth-verify-code");
        apiFetch("/.netlify/functions/api-auth-verify-post", {
            method: "POST",
            body: {email, code, ...(name && {name})},
            onSuccess: (data) => {
                clearLoadingState("#auth-verify-code");
                setSessionUser({name: data.name, email});
                onSuccess({email, name: data.name});
            },
            onError: (...args) => {
                clearLoadingState("#auth-verify-code");
                (onError || (() => {}))(...args);
            },
        });
    });
}
