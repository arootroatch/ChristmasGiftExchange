import {addEventListener, pushHTML, selectElement, setLoadingState, escapeAttr, apiFetch} from "../../../utils.js";
import {focusModal} from "../../../modalFocus.js";
import {completeExchange} from "../../state.js";
import btnStyles from '../../../../assets/styles/exchange/components/buttons.module.css';
import confirmStyles from '../../../../assets/styles/exchange/components/email-confirmation.module.css';

const failedEmailsId = "failedEmails";
const retryEmailsBtnId = "retryEmailsBtn";
const backToEmailsBtnId = "backToEmailsBtn";
const viewResultsBtnId = "viewResultsBtn";

let retryCount = 0;

export function resetRetryCount() {
  retryCount = 0;
}

export function removeFailedEmails() {
  selectElement(`#${failedEmailsId}`)?.remove();
}

function emailList(message, emails) {
  if (emails.length === 0) return "";
  return `
      <p>${message}</p>
      <ul>${emails.map(e => `<li>${escapeAttr(e)}</li>`).join('')}</ul>`;
}

function button(id, text) {
  return `<button class="${btnStyles.button}" id="${id}">${text}</button>`;
}

function failedEmailsTemplate({undeliverable, retryable, retriesExhausted}) {
  const hasUndeliverable = undeliverable.length > 0;
  const canRetry = retryable.length > 0 && !retriesExhausted;
  const retryableMessage = retriesExhausted
    ? "We're sorry, but we were unable to send emails to the following addresses after multiple attempts:"
    : "However, we were unable to send emails to the following addresses:";
  return `
    <div id="${failedEmailsId}" class="${confirmStyles.sendEmails} show">
      <p>Your exchange data has been saved. You can retrieve it by entering a participant's email in the recipient search on the home page.</p>
      ${emailList("We can't deliver to these addresses. Please check them for typos:", undeliverable)}
      ${emailList(retryableMessage, retryable)}
      ${hasUndeliverable ? "<p>If an address is already right, please contact that participant directly.</p>" : ""}
      ${retryable.length > 0 && retriesExhausted ? "<p>Please contact these participants directly.</p>" : ""}
      ${hasUndeliverable ? button(backToEmailsBtnId, "Correct addresses") : ""}
      ${canRetry ? button(retryEmailsBtnId, "Retry") : ""}
      ${canRetry && !hasUndeliverable ? button(backToEmailsBtnId, "\u2190 Back") : ""}
      ${canRetry ? "" : button(viewResultsBtnId, "View Results")}
    </div>`;
}

function onClick(id, handler) {
  if (selectElement(`#${id}`)) addEventListener(`#${id}`, "click", handler);
}

function subsetFor(emails, {participants, assignments}) {
  const failed = participants.filter(p => emails.includes(p.email));
  const names = new Set(failed.map(p => p.name));
  return {participants: failed, assignments: assignments.filter(a => names.has(a.giver))};
}

// undeliverableEmails is the part of emailsFailed that will never succeed as typed, so retrying can't help.
export function showFailedEmails(emailsFailed, payload, {onBack, undeliverableEmails = []} = {}) {
  const failed = subsetFor(emailsFailed, payload);
  const undeliverable = emailsFailed.filter(e => undeliverableEmails.includes(e));
  const retryable = emailsFailed.filter(e => !undeliverableEmails.includes(e));

  pushHTML("body", failedEmailsTemplate({undeliverable, retryable, retriesExhausted: retryCount >= 1}));
  onClick(retryEmailsBtnId, () =>
    retryFailedEmails({retryable, undeliverable}, {exchangeId: payload.exchangeId, ...failed}, onBack)
  );
  onClick(backToEmailsBtnId, () => {
    removeFailedEmails();
    if (onBack) onBack(failed.participants, failed.assignments);
  });
  onClick(viewResultsBtnId, () => completeExchange("results"));
  focusModal(selectElement(`#${failedEmailsId}`), {label: "Some emails couldn't be sent"});
}

async function retryFailedEmails({retryable, undeliverable}, payload, onBack) {
  setLoadingState(`#${retryEmailsBtnId}`);

  await apiFetch("/.netlify/functions/api-giver-retry-post", {
    method: "POST",
    body: {exchangeId: payload.exchangeId, participantEmails: retryable},
    onSuccess: ({emailsFailed = [], undeliverableEmails = []}) => {
      removeFailedEmails();
      const stillFailed = [...undeliverable, ...emailsFailed];
      if (stillFailed.length > 0) {
        retryCount++;
        showFailedEmails(stillFailed, payload, {
          onBack,
          undeliverableEmails: [...undeliverable, ...undeliverableEmails],
        });
      } else {
        completeExchange("success");
      }
    },
    onError: () => {
      removeFailedEmails();
      completeExchange("error");
    },
    fallbackMessage: "Retry failed.",
  });
}
