import {beforeEach, describe, expect, it} from "vitest";
import {focusModal} from "../src/modalFocus.js";

describe("focusModal", () => {
  let modal;

  beforeEach(() => {
    document.body.innerHTML = `<div id="test-modal"><h2>Save this?</h2><input class="first"><button>Yes</button></div>`;
    modal = document.querySelector("#test-modal");
  });

  it("focuses the requested field", () => {
    focusModal(modal, {focusOn: ".first"});

    expect(document.activeElement).toBe(modal.querySelector(".first"));
  });

  it("focuses the modal itself when no field is requested", () => {
    focusModal(modal);

    expect(document.activeElement).toBe(modal);
  });

  it("is announced as a dialog named by its heading", () => {
    focusModal(modal);

    expect(modal.getAttribute("role")).toBe("dialog");
    expect(document.getElementById(modal.getAttribute("aria-labelledby")).textContent).toBe("Save this?");
  });

  it("uses the given label instead of the heading", () => {
    focusModal(modal, {label: "Exchange complete"});

    expect(modal.getAttribute("aria-label")).toBe("Exchange complete");
    expect(modal.hasAttribute("aria-labelledby")).toBe(false);
  });
});
