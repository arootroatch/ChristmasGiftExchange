import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {resetState, shouldDisplayErrorSnackbar, stubFetch} from "../../../shared/specHelper";
import {getState, setOrganizer} from "../../../../src/exchange/state";
import {init as initSnackbar} from "../../../../src/Snackbar";
import {init} from "../../../../src/exchange/components/EmailTable/EmailTable";
import {resultsTableHtml, showConfirmation} from "../../../../src/exchange/components/EmailTable/SendResults";

function setupState() {
  getState().isSecretSanta = false;
  getState().participants = [{name: "Alex", email: ""}, {name: "Whitney", email: ""}];
  getState().assignments = [{giver: "Alex", recipient: "Whitney"}, {giver: "Whitney", recipient: "Alex"}];
  getState().exchangeId = "55eacc44-5530-4d2b-92b7-19c375e70903";
  getState().houses = [{id: "house-1", name: "Family", members: ["Alex", "Whitney"]}];
  setOrganizer();
}

describe("SendResults", () => {
  beforeAll(() => {
    initSnackbar();
    init();
  });

  beforeEach(() => {
    resetState();
    document.querySelector("#sendResultsConfirm")?.remove();
    document.querySelector("#sendResults")?.remove();
    document.querySelector("#emailTable")?.remove();
  });

  describe("showConfirmation cancel button", () => {
    it("does not show back button on confirmation screen", () => {
      showConfirmation({isSecretSanta: false});
      expect(document.querySelector("#sendResultsBackBtn")).toBeNull();
    });

    it("cancel button removes confirmation", () => {
      showConfirmation({isSecretSanta: false});
      expect(document.querySelector("#sendResultsConfirm")).not.toBeNull();

      document.querySelector("#sendResultsCancelBtn").click();

      expect(document.querySelector("#sendResultsConfirm")).toBeNull();
    });
  });

  describe("Continue button calls API directly", () => {
    it("does not render name or email inputs", () => {
      setupState();
      showConfirmation(getState());
      document.querySelector("#sendResultsConfirmBtn").click();

      expect(document.querySelector("#sendResultsName")).toBeNull();
      expect(document.querySelector("#sendResultsEmail")).toBeNull();
    });

    it("calls api-results-email-post with the exchange so it's saved to the dashboard", async () => {
      setupState();
      stubFetch(true, 200, {message: "sent"});

      showConfirmation(getState());
      document.querySelector("#sendResultsConfirmBtn").click();

      await vi.waitFor(() => {
        expect(global.fetch).toHaveBeenCalledTimes(1);
      });

      const [url, options] = global.fetch.mock.calls[0];
      expect(url).toBe("/.netlify/functions/api-results-email-post");
      expect(options.method).toBe("POST");
      const body = JSON.parse(options.body);
      expect(body.exchangeId).toBe("55eacc44-5530-4d2b-92b7-19c375e70903");
      expect(body.isSecretSanta).toBe(false);
      expect(body.houses).toEqual([{name: "Family", members: ["Alex", "Whitney"]}]);
      expect(body.assignments).toEqual([
        {giver: "Alex", recipient: "Whitney"},
        {giver: "Whitney", recipient: "Alex"},
      ]);
    });

    it("removes confirmation modal after clicking Continue", async () => {
      setupState();
      stubFetch(true, 200, {message: "sent"});

      showConfirmation(getState());
      document.querySelector("#sendResultsConfirmBtn").click();

      expect(document.querySelector("#sendResultsConfirm")).toBeNull();
    });

    it("shows error snackbar on API failure", async () => {
      setupState();
      stubFetch(false, 400, {error: "Bad request"});

      showConfirmation(getState());
      document.querySelector("#sendResultsConfirmBtn").click();

      await vi.waitFor(() => {
        shouldDisplayErrorSnackbar("Bad request");
      });
    });
  });

  it("moves focus to the confirmation when it opens", () => {
    showConfirmation({isSecretSanta: false});

    const confirmation = document.querySelector("#sendResultsConfirm");
    expect(document.activeElement).toBe(confirmation);
    expect(confirmation.getAttribute("aria-label")).toBe("Send me the results");
  });

  describe("closing with the keyboard", () => {
    function openFromEmailTable() {
      setupState();
      document.querySelector("#sendResultsBtn").focus();
      document.querySelector("#sendResultsBtn").click();
    }

    it("returns focus to the email popup on cancel", () => {
      openFromEmailTable();

      document.querySelector("#sendResultsCancelBtn").click();

      expect(document.activeElement.id).toBe("sendResultsBtn");
    });

    it("cancels on Escape", () => {
      openFromEmailTable();

      document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", {key: "Escape", bubbles: true}));

      expect(document.querySelector("#sendResultsConfirm")).toBeNull();
      expect(document.querySelector("#emailTable").classList).toContain("show");
    });

    it("returns focus to the email popup when sending starts", () => {
      openFromEmailTable();
      stubFetch(false, 400, {error: "Nope"});

      document.querySelector("#sendResultsConfirmBtn").click();

      expect(document.activeElement.id).toBe("sendResultsBtn");
    });
  });

  it("announces the emailed results as a table", () => {
    document.body.insertAdjacentHTML("beforeend", `<div id="results-under-test">${resultsTableHtml({assignments: [{giver: "Alex", recipient: "Whitney"}]})}</div>`);
    const table = document.querySelector('#results-under-test [role="table"]');

    expect([...table.querySelectorAll('[role="cell"]')].map(cell => cell.textContent)).toEqual(["Alex", "Whitney"]);
    document.querySelector("#results-under-test").remove();
  });
});
