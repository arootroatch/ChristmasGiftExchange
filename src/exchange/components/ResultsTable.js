import {addEventListener, pushHTML, selectElement} from "../../utils.js";
import {ExchangeEvents as Events, exchangeEvents as stateEvents, requestEmailResults} from "../state.js";
import {resultRowTemplate, resultsGridTemplate} from "./resultsTemplates.js";
import btnStyles from '../../../assets/styles/exchange/components/buttons.module.css';
import tableStyles from '../../../assets/styles/exchange/components/table.module.css';

export {tableStyles};

const tableId = "results-table";
const tableBodyId = "table-body";
const flexDivSelector = "#flex-div";

function template() {
  return `<div class="${tableStyles.resultsCard}" id="${tableId}">
    <div class="${tableStyles.resultsCardHeader}">
      <h2>Results</h2>
      <div id="email-results-slot"></div>
    </div>
    ${resultsGridTemplate({bodyId: tableBodyId})}
  </div>`;
}

function renderEmailResultsButton() {
  const slot = selectElement("#email-results-slot");
  if (!slot) return;
  slot.innerHTML = `<button class="${btnStyles.btnBottom} ${tableStyles.emailResultsBtn}" id="email-results-btn">Email Results</button>`;
  addEventListener("#email-results-btn", "click", requestEmailResults);
}

function render() {
  remove();
  pushHTML(flexDivSelector, template());
}

function remove() {
  selectElement(`#${tableId}`)?.remove();
}

function clearTable() {
  const tbody = selectElement(`#${tableBodyId}`);
  while (tbody?.firstChild) {
    tbody.removeChild(tbody.firstChild);
  }
}

function renderResults(assignments) {
  clearTable();
  const html = assignments.map((assignment, i) => resultRowTemplate(assignment, {
    className: "card-slide",
    style: i > 0 ? `animation-delay: ${(i * 0.07).toFixed(2)}s` : "",
  })).join("");
  pushHTML(`#${tableBodyId}`, html);
}

export function init() {
  stateEvents.on(Events.EXCHANGE_STARTED, ({isSecretSanta}) => {
    if (isSecretSanta) {
      remove();
    } else {
      render();
    }
  });
  stateEvents.on(Events.RECIPIENTS_ASSIGNED, ({isGenerated, isSecretSanta, assignments}) => {
    if (isGenerated && !isSecretSanta) {
      renderResults(assignments);
      renderEmailResultsButton();
      setTimeout(() => {
        selectElement(`#${tableId}`)?.scrollIntoView({behavior: 'smooth', block: 'start'});
      });
    }
  });
}
