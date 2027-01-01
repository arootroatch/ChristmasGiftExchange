import {
  ExchangeEvents as Events,
  exchangeEvents as stateEvents,
  removeHouseFromState,
  renameHouse
} from "../state.js";
import {addEventListener, escapeAttr, leftContainerId, pushHTML, selectElement} from "../../utils.js";
import btnStyles from '../../../assets/styles/exchange/components/buttons.module.css';
import cardStyles from '../../../assets/styles/exchange/components/participant-card.module.css';

export function init() {
  stateEvents.on(Events.HOUSE_ADDED, onHouseAdded);
  stateEvents.on(Events.HOUSE_REMOVED, onHouseRemoved);
  stateEvents.on(Events.HOUSE_RENAMED, onHouseRenamed);
  stateEvents.on(Events.NAME_ADDED_TO_HOUSE, onNameChange);
  stateEvents.on(Events.NAME_REMOVED_FROM_HOUSE, onNameChange);
}

function onHouseAdded({houseID, houses}) {
  if (!selectElement(`#${leftContainerId}`)) return;
  const house = houses.find(h => h.id === houseID);
  const html = template(houseID, escapeAttr(house.name));
  pushHTML(`#${leftContainerId}`, html);
  attachListeners(houseID);
  setTimeout(() => window.scrollTo({top: document.body.scrollHeight, behavior: 'smooth'}));
}

function onHouseRemoved({houseID}) {
  selectElement(`#${houseID}`)?.remove();
}

function template(houseID, displayName) {
  return `
      <div class="${cardStyles.card} ${cardStyles.household} card-slide-slow" id="${houseID}" data-testid="household" role="group" tabindex="-1" aria-label="${displayName}">
        <h2><span contenteditable="true" role="textbox" aria-label="House name" class="house-name">${displayName}</span> <span class="edit-span" aria-hidden="true">(Click here to rename)</span></h2>
        <div data-slot="names-${houseID}" class="${cardStyles.nameContainer}">
          <p class="house-placeholder ghost-text">Drop names here or select them from the dropdown</p>
        </div>
        <div data-slot="select-${houseID}"></div>
        <button class="${btnStyles.button} ${btnStyles.deleteHouse}" id="${houseID}-delete" aria-label="Delete House: ${displayName}">Delete House</button>
      </div>`;
}

function attachListeners(houseID) {
  addEventListener(`#${houseID}-delete`, 'click', deleteHouse);
  addEventListener(`#${houseID} .house-name`, 'blur', saveHouseName);
  addEventListener(`#${houseID} .house-name`, 'keydown', finishRenamingOnEnter);
  addEventListener(`#${houseID} .edit-span`, 'click', () => selectElement(`#${houseID} .house-name`).focus());
}

function saveHouseName() {
  const houseDiv = this.closest(`.${cardStyles.household}`);
  const newName = this.textContent.trim();
  if (newName !== houseDiv.getAttribute('aria-label')) houseDiv.querySelector('.edit-span')?.remove();
  renameHouse(houseDiv.id, newName);
}

// Leaving the field saves the name.
function finishRenamingOnEnter(event) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  this.closest(`.${cardStyles.household}`).focus();
}

function onHouseRenamed({houseID, name}) {
  const houseDiv = selectElement(`#${houseID}`);
  if (!houseDiv) return;
  houseDiv.setAttribute('aria-label', name);
  houseDiv.querySelector('.house-name').textContent = name;
  selectElement(`#${houseID}-delete`).setAttribute('aria-label', `Delete House: ${name}`);
}

function onNameChange({houseID, members}) {
  const placeholder = selectElement(`#${houseID} .house-placeholder`);
  if (!placeholder) return;
  placeholder.style.display = members.length > 0 ? "none" : "";
}

function deleteHouse() {
  const houseDiv = this.closest(`.${cardStyles.household}`) || this.parentNode;
  const houseID = houseDiv.id;
  removeHouseFromState(houseID);
  selectElement('.ghost-house-btn')?.focus();
}
