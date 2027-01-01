import {addEventListener, pushHTML, selectElement, apiFetch} from "../../../utils.js";
import {showError} from "../../../Snackbar.js";
import {closeModal, focusModal} from "../../../modalFocus.js";
import {completeExchange} from "../../state.js";
import btnStyles from '../../../../assets/styles/exchange/components/buttons.module.css';
import {tableStyles} from '../ResultsTable.js';
import {resultRowTemplate, resultsGridTemplate} from '../resultsTemplates.js';
import confirmStyles from '../../../../assets/styles/exchange/components/email-confirmation.module.css';

const confirmId = "sendResultsConfirm";
const confirmBtnId = "sendResultsConfirmBtn";
const cancelBtnId = "sendResultsCancelBtn";

export {confirmId};

export function removeAll() {
  selectElement(`#${confirmId}`)?.remove();
}

export function resultsTableHtml({assignments}) {
  const rows = assignments.map(assignment => resultRowTemplate(assignment)).join("");
  return `<div class="${tableStyles.resultsCard} ${tableStyles.embedded}"><h2>Results</h2>${resultsGridTemplate({rows})}</div>`;
}

function confirmationTemplate({isSecretSanta}) {
  let html = `
    <div id="${confirmId}" class="${confirmStyles.sendEmails} show">
      <p>We'll email the results only to you and save them in your dashboard. Your participants won't be emailed, so they won't be able to look up who they drew, wishlists or contact info.</p>`;
  if (isSecretSanta) {
    html += `<p>This will reveal all gift exchange assignments on your screen.</p>`;
  }
  html += `
      <div>
        <button class="${btnStyles.button}" id="${confirmBtnId}">Continue</button>
        <button class="${btnStyles.button}" id="${cancelBtnId}">Cancel</button>
      </div>
    </div>`;
  return html;
}

export function showConfirmation(state) {
  pushHTML("body", confirmationTemplate(state));
  addEventListener(`#${confirmBtnId}`, "click", () => submitResults(state));
  const modal = selectElement(`#${confirmId}`);
  const cancel = () => closeModal(modal);
  addEventListener(`#${cancelBtnId}`, "click", cancel);
  focusModal(modal, {label: "Send me the results", onEscape: cancel});
}

async function submitResults({exchangeId, isSecretSanta, houses, assignments}) {
  closeModal(selectElement(`#${confirmId}`));

  await apiFetch("/.netlify/functions/api-results-email-post", {
    method: "POST",
    body: {
      exchangeId,
      isSecretSanta,
      houses: houses.map(h => ({name: h.name, members: h.members})),
      assignments,
    },
    onSuccess: () => {
      completeExchange("success");
    },
    onError: (msg) => {
      showError(msg);
    },
    fallbackMessage: "Failed to send results. Please try again.",
  });
}
