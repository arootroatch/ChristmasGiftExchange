import {ExchangeEvents as Events, exchangeEvents as stateEvents, getExchangePayload, completeExchange} from "../state.js";
import {selectElement, pushHTML, addEventListener, apiFetch, setLoadingState, clearLoadingState} from "../../utils.js";
import {focusModal} from "../../modalFocus.js";
import {showError} from "../../Snackbar.js";
import {getSessionUser} from "../../session.js";
import {removeOrganizerGate, showOrganizerGate} from "./organizerGate.js";
import {organizerBenefitsTemplate} from "./organizerBenefits.js";
import btnStyles from '../../../assets/styles/exchange/components/buttons.module.css';
import confirmStyles from '../../../assets/styles/exchange/components/email-confirmation.module.css';

const containerId = "linkExchangeContainer";
let isSaving = false;
let lastClickedId = null;

export function init() {
  stateEvents.on(Events.RECIPIENTS_ASSIGNED, (state) => {
    if (state.isLinkMode) render();
  });
  stateEvents.on(Events.EXCHANGE_STARTED, () => {
    selectElement(`#${containerId}`)?.remove();
    removeOrganizerGate();
  });
}

function promptTemplate() {
  return `<div id="${containerId}" class="${confirmStyles.sendEmails} show">
    <h2>Save this exchange? (optional)</h2>
    ${organizerBenefitsTemplate("link")}
    <div>
      <button class="${btnStyles.button}" id="linkSaveYesBtn">Yes, save it</button>
      <button class="${btnStyles.button}" id="linkSaveNoBtn">No thanks</button>
    </div>
  </div>`;
}

function render() {
  selectElement(`#${containerId}`)?.remove();
  isSaving = false;
  pushHTML("body", promptTemplate());
  addEventListener("#linkSaveNoBtn", "click", handleNoThanksClick);
  addEventListener("#linkSaveYesBtn", "click", handleYesClick);
  focusModal(selectElement(`#${containerId}`));
}

function setSaveButtonsLoading(clickedId) {
  const otherId = clickedId === "linkSaveNoBtn" ? "linkSaveYesBtn" : "linkSaveNoBtn";
  if (selectElement(`#${clickedId}`)) setLoadingState(`#${clickedId}`);
  const otherBtn = selectElement(`#${otherId}`);
  if (otherBtn) otherBtn.disabled = true;
}

function clearSaveButtonsLoading(clickedId) {
  const otherId = clickedId === "linkSaveNoBtn" ? "linkSaveYesBtn" : "linkSaveNoBtn";
  if (selectElement(`#${clickedId}`)) clearLoadingState(`#${clickedId}`);
  const otherBtn = selectElement(`#${otherId}`);
  if (otherBtn) otherBtn.disabled = false;
}

function saveFrom(clickedId) {
  isSaving = true;
  lastClickedId = clickedId;
  setSaveButtonsLoading(clickedId);
  createLinkExchange();
}

function handleNoThanksClick() {
  if (isSaving) return;
  saveFrom("linkSaveNoBtn");
}

function handleYesClick() {
  if (isSaving) return;
  if (getSessionUser()) {
    saveFrom("linkSaveYesBtn");
  } else {
    showVerifyStep();
  }
}

function showVerifyStep() {
  selectElement(`#${containerId}`)?.remove();
  showOrganizerGate({
    heading: "Verify your email to save this exchange",
    onSuccess: () => {
      // Back to the prompt so a failed save can be retried, now with a session.
      render();
      saveFrom("linkSaveYesBtn");
    },
  });
}

function buildPayload() {
  const {exchangeId, houses, assignments} = getExchangePayload();
  return {
    exchangeId,
    houses: houses.map(h => ({name: h.name, members: h.members})),
    participants: assignments.map(a => ({name: a.giver, recipient: a.recipient})),
    saveForOrganizer: lastClickedId === "linkSaveYesBtn",
  };
}

async function createLinkExchange() {
  await apiFetch("/.netlify/functions/api-link-exchange-post", {
    method: "POST",
    body: buildPayload(),
    onSuccess: () => {
      selectElement(`#${containerId}`)?.remove();
      completeExchange("link");
    },
    onError: (msg) => {
      isSaving = false;
      clearSaveButtonsLoading(lastClickedId);
      showError(msg);
    },
    fallbackMessage: "Failed to create link. Please try again.",
  });
}
