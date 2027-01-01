import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {
  addHouseToDOM,
  change,
  clearNameSelects,
  click,
  enterName,
  initReactiveSystem,
  moveNameToHouse,
  removeAllHouses,
  removeAllNames,
  resetState,
  shouldNotSelect,
  shouldSelect
} from "../../shared/specHelper";
import {addEventListener} from "../../../src/utils";
import {dragLeave} from "../../../src/exchange/dragDrop";
import cardStyles from '../../../assets/styles/exchange/components/participant-card.module.css';
import {insertNameFromSelect} from "../../../src/exchange/components/Select";
import {getState} from "../../../src/exchange/state";
import * as stateModule from "../../../src/exchange/state";

vi.mock(import("/src/utils.js"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    addEventListener: vi.fn(original.addEventListener),
  };
});

window.scrollTo = vi.fn();

describe('addHouse', () => {
  beforeAll(() => {
    initReactiveSystem();
  });

  beforeEach(() => {
    resetState();
    addHouseToDOM();
  })

  it('should add house to DOM', () => {
    shouldSelect("#house-0-select");
    shouldSelect("#house-0");
    shouldSelect("#house-0-delete");
  });

  it('should add house to state', () => {
    const house = getState().houses.find(h => h.id === "house-0");
    expect(house).toBeDefined();
    expect(house.members).toEqual([]);
  });

  it('adds click event listener to delete house button', () => {
    expect(addEventListener).toHaveBeenCalledWith("#house-0-delete", "click", expect.any(Function));
  });

  it('adds change event listener to name select', () => {
    removeAllHouses();
    resetState();
    addHouseToDOM();
    expect(addEventListener).toHaveBeenCalledWith("#house-0-select", "change", insertNameFromSelect);
  });

  it("scrolls page to bottom after other event handlers complete", () => {
    vi.useFakeTimers();
    window.scrollTo.mockClear();
    addHouseToDOM();

    expect(window.scrollTo).not.toHaveBeenCalled();
    vi.runAllTimers();

    expect(window.scrollTo).toHaveBeenLastCalledWith({top: document.body.scrollHeight, behavior: 'smooth'});
    vi.useRealTimers();
  });
});

describe("deleteHouse", () => {

  beforeAll(() => {
    initReactiveSystem();
  });
  beforeEach(() => {
    resetState();
    removeAllNames();
    enterName("Alex");
    enterName("Whitney");
    addHouseToDOM();
    moveNameToHouse("#house-0-select", "Alex");
    moveNameToHouse("#house-0-select", "Whitney");
  });

  it("puts names back in participants list", () => {
    expect(document.querySelectorAll(`#house-0 .${cardStyles.nameContainer} .name-wrapper`).length).toBe(2);
    expect(getState().participants.length).toBe(2);
    expect(getState().houses.find(h => h.id === "house-0").members.length).toBe(2);

    click("#house-0-delete")

    // Verify state is updated
    expect(getState().houses.find(h => h.id === "house-0")).toBeUndefined();

    // Verify names are back in participants list
    const participants = document.querySelector("#participants");
    const participantNames = Array.from(participants.querySelectorAll(".name-wrapper"));
    expect(participantNames.length).toBe(2);

    // Verify names are Alex and Whitney
    const nameTexts = participantNames.map(el => el.querySelector('.name-entered').textContent);
    expect(nameTexts).toContain('Alex');
    expect(nameTexts).toContain('Whitney');
  });

  it("deletes houseDiv", () => {
    removeAllHouses();
    resetState();
    addHouseToDOM();
    click("#house-0-delete");
    expect(document.querySelector("#house-0")).toBeNull();
  })

  it("removes house from state", () => {
    expect(getState().houses.find(h => h.id === "house-0")).toBeDefined();
    click("#house-0-delete");
    expect(getState().houses.find(h => h.id === "house-0")).toBeUndefined();
  })


});

describe('insertNameFromSelect', () => {
  let select;

  beforeAll(() => {
    initReactiveSystem();
  });

  beforeEach(() => {
    resetState();
    removeAllNames();
    removeAllHouses();
    clearNameSelects();
    enterName("Alex");
    addHouseToDOM();
    select = document.querySelector("#house-0-select");
  })

  it('sets select back to default', () => {
    change("#house-0-select", "Alex");
    expect(select.textContent).toContain("-- Select a name --");
  });

  it("adds name to house div and removes from participant list", () => {
    change("#house-0-select", "Alex");
    // Check that Alex is now in the house container (re-rendered by reactive system)
    shouldSelect(`#house-0 .${cardStyles.nameContainer} #wrapper-Alex`);
    // Check that Alex is not in participants list
    shouldNotSelect("#participants #wrapper-Alex");
  })

  it("adds name to house in state", () => {
    change("#house-0-select", "Alex");
    expect(getState().houses.find(h => h.id === "house-0").members).toContain("Alex");
  })

  it("adds name to participant list and removes from house div", () => {
    change("#house-0-select", "Alex");
    change("#name-list-select", "Alex");
    // Check that Alex is now in participants list (re-rendered by reactive system)
    shouldSelect("#participants #wrapper-Alex");
    // Check that Alex is not in house container
    shouldNotSelect(`#house-0 .${cardStyles.nameContainer} #wrapper-Alex`);
  })

  it("calls removeNameFromHouse when moving name from house to main list", () => {
    change("#house-0-select", "Alex");

    const removeNameSpy = vi.spyOn(stateModule, "removeNameFromHouse");
    change("#name-list-select", "Alex");

    expect(removeNameSpy).toHaveBeenCalledWith("house-0", "Alex");
  })
});

describe("house select filtering", () => {
  beforeAll(() => {
    initReactiveSystem();
  });

  beforeEach(() => {
    resetState();
    removeAllNames();
    removeAllHouses();
    enterName("Alex");
    enterName("Whitney");
    enterName("Carol");
    addHouseToDOM();
  });

  it("shows all participants in house select initially", () => {
    const options = document.querySelectorAll("#house-0-select option:not([value='default'])");
    const names = Array.from(options).map(o => o.value);
    expect(names).toContain("Alex");
    expect(names).toContain("Whitney");
    expect(names).toContain("Carol");
  });

  it("excludes names already in the house from that house's select", () => {
    moveNameToHouse("#house-0-select", "Alex");
    const options = document.querySelectorAll("#house-0-select option:not([value='default'])");
    const names = Array.from(options).map(o => o.value);
    expect(names).not.toContain("Alex");
    expect(names).toContain("Whitney");
    expect(names).toContain("Carol");
  });

  it("re-adds name to select when removed from house", () => {
    moveNameToHouse("#house-0-select", "Alex");
    change("#name-list-select", "Alex");
    const options = document.querySelectorAll("#house-0-select option:not([value='default'])");
    const names = Array.from(options).map(o => o.value);
    expect(names).toContain("Alex");
  });

  it("does not affect other house selects", () => {
    addHouseToDOM();
    moveNameToHouse("#house-0-select", "Alex");
    const house1Options = document.querySelectorAll("#house-1-select option:not([value='default'])");
    const names = Array.from(house1Options).map(o => o.value);
    expect(names).toContain("Alex");
    expect(names).toContain("Whitney");
    expect(names).toContain("Carol");
  });
});

describe("empty house placeholder", () => {
  beforeAll(() => {
    initReactiveSystem();
  });

  beforeEach(() => {
    resetState();
    removeAllNames();
    removeAllHouses();
    enterName("Alex");
    addHouseToDOM();
  });

  it("shows placeholder text when house is empty", () => {
    const placeholder = document.querySelector("#house-0 .house-placeholder");
    expect(placeholder).not.toBeNull();
    expect(placeholder.textContent).toContain("Drop names here");
  });

  it("hides placeholder when a name is added to the house", () => {
    moveNameToHouse("#house-0-select", "Alex");
    const placeholder = document.querySelector("#house-0 .house-placeholder");
    expect(placeholder.style.display).toBe("none");
  });

  it("shows placeholder again when all names are removed from house", () => {
    moveNameToHouse("#house-0-select", "Alex");
    expect(document.querySelector("#house-0 .house-placeholder").style.display).toBe("none");
    change("#name-list-select", "Alex");
    expect(document.querySelector("#house-0 .house-placeholder").style.display).not.toBe("none");
  });
});

describe("dragging over a house that has names", () => {
  it("keeps the placeholder hidden after the drag leaves", () => {
    initReactiveSystem();
    resetState();
    removeAllNames();
    removeAllHouses();
    enterName("Alex");
    addHouseToDOM();
    moveNameToHouse("#house-0-select", "Alex");

    dragLeave({target: document.querySelector("#house-0 .name-wrapper"), relatedTarget: document.body});

    expect(document.querySelector("#house-0 .house-placeholder").style.display).toBe("none");
  });
});

describe("house names and keyboard use", () => {
  const house = () => document.querySelector("#house-0");
  const nameField = () => house().querySelector('[role="textbox"]');

  beforeAll(() => {
    initReactiveSystem();
  });

  beforeEach(() => {
    removeAllHouses();
    resetState();
    addHouseToDOM();
  });

  function rename(name) {
    nameField().textContent = name;
    nameField().dispatchEvent(new window.Event("blur"));
  }

  it("labels the editable name", () => {
    expect(nameField().getAttribute("contenteditable")).toBe("true");
    expect(nameField().getAttribute("aria-label")).toBe("House name");
    expect(nameField().textContent).toBe("House 1");
  });

  it("keeps the rename hint out of the saved name", () => {
    nameField().dispatchEvent(new window.Event("blur"));

    expect(getState().houses[0].name).toBe("House 1");
  });

  it("names the house, its dropdown and its delete button", () => {
    expect(house().getAttribute("role")).toBe("group");
    expect(house().getAttribute("aria-label")).toBe("House 1");
    expect(document.querySelector("#house-0-select").getAttribute("aria-label")).toBe("Add a name to House 1");
    expect(document.querySelector("#house-0-delete").getAttribute("aria-label")).toBe("Delete House: House 1");
  });

  it("updates those names when the house is renamed", () => {
    rename("The Smiths");

    expect(house().getAttribute("aria-label")).toBe("The Smiths");
    expect(document.querySelector("#house-0-select").getAttribute("aria-label")).toBe("Add a name to The Smiths");
    expect(document.querySelector("#house-0-delete").getAttribute("aria-label")).toBe("Delete House: The Smiths");
  });

  it("drops the rename hint once the house has been renamed", () => {
    rename("House 1");
    expect(house().querySelector(".edit-span")).not.toBeNull();

    rename("The Smiths");
    expect(house().querySelector(".edit-span")).toBeNull();
  });

  it("finishes renaming on Enter instead of adding a line", () => {
    nameField().focus();
    nameField().textContent = "The Smiths";
    const enter = new window.KeyboardEvent("keydown", {key: "Enter", bubbles: true, cancelable: true});
    nameField().dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(true);
    expect(getState().houses[0].name).toBe("The Smiths");
    expect(document.activeElement).toBe(house());
  });

  it("starts renaming when the hint is clicked", () => {
    house().querySelector(".edit-span").click();

    expect(document.activeElement).toBe(nameField());
  });

  it("shows a reused exchange's house names as text", () => {
    removeAllHouses();
    stateModule.loadExchange({isSecretSanta: false, participants: [], houses: [{name: "<b>Smiths</b>", members: []}]});

    expect(nameField().textContent).toBe("<b>Smiths</b>");
    expect(house().getAttribute("aria-label")).toBe("<b>Smiths</b>");
  });

  it("moves focus to the add house button when a house is deleted", () => {
    ["Alex", "Whitney", "Hunter"].forEach(enterName);

    click("#house-0-delete");

    expect(document.activeElement.classList).toContain("ghost-house-btn");
  });
});
