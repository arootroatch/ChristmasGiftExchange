import {beforeEach, describe, expect, it, vi} from "vitest";
import {closeModal, focusModal} from "../src/modalFocus.js";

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

  function press(key, options = {}) {
    const event = new window.KeyboardEvent("keydown", {key, bubbles: true, cancelable: true, ...options});
    document.activeElement.dispatchEvent(event);
    return event;
  }

  describe("Tab", () => {
    it("wraps from the last control to the first", () => {
      focusModal(modal);
      modal.querySelector("button").focus();

      press("Tab");

      expect(document.activeElement).toBe(modal.querySelector(".first"));
    });

    it("wraps backwards from the first control to the last", () => {
      focusModal(modal, {focusOn: ".first"});

      press("Tab", {shiftKey: true});

      expect(document.activeElement).toBe(modal.querySelector("button"));
    });

    it("wraps backwards from the modal itself to the last control", () => {
      focusModal(modal);

      press("Tab", {shiftKey: true});

      expect(document.activeElement).toBe(modal.querySelector("button"));
    });

    it("leaves moves between controls inside the modal to the browser", () => {
      focusModal(modal, {focusOn: ".first"});

      expect(press("Tab").defaultPrevented).toBe(false);
    });

    it("skips disabled controls when wrapping", () => {
      modal.insertAdjacentHTML("beforeend", "<button disabled>Busy</button>");
      focusModal(modal);
      modal.querySelector("button").focus();

      press("Tab");

      expect(document.activeElement).toBe(modal.querySelector(".first"));
    });

    it("returns to the modal when focus was dropped on the page", () => {
      focusModal(modal);
      document.activeElement.blur();

      press("Tab");

      expect(document.activeElement).toBe(modal.querySelector(".first"));
    });

    it("is left alone once the modal is gone", () => {
      focusModal(modal);
      modal.remove();

      expect(press("Tab").defaultPrevented).toBe(false);
    });
  });

  describe("Escape", () => {
    it("runs the modal's dismiss action", () => {
      const onEscape = vi.fn();
      focusModal(modal, {onEscape});

      press("Escape");

      expect(onEscape).toHaveBeenCalledTimes(1);
    });

    it("only dismisses the modal on top", () => {
      const onEscape = vi.fn();
      focusModal(modal, {onEscape});
      document.body.insertAdjacentHTML("beforeend", `<div id="top-modal"><h2>Sure?</h2></div>`);
      const onEscapeTop = vi.fn();
      focusModal(document.querySelector("#top-modal"), {onEscape: onEscapeTop});

      press("Escape");

      expect(onEscapeTop).toHaveBeenCalledTimes(1);
      expect(onEscape).not.toHaveBeenCalled();
    });
  });

  describe("closeModal", () => {
    it("removes the modal and returns focus to what opened it", () => {
      document.body.insertAdjacentHTML("beforeend", `<button id="opener">Open</button>`);
      document.querySelector("#opener").focus();
      focusModal(modal);

      closeModal(modal);

      expect(document.querySelector("#test-modal")).toBeNull();
      expect(document.activeElement.id).toBe("opener");
    });
  });
});
