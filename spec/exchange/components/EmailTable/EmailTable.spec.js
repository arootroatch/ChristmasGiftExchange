import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {
  click,
  installParticipantNames,
  installGivers,
  resetState,
  shouldDisplayEmailTable,
  shouldDisplayErrorSnackbar,
} from "../../../shared/specHelper";
import "../../../../src/exchange/components/Name";
import {assignRecipients, setOrganizer, startExchange, getState} from "../../../../src/exchange/state";
import * as state from "../../../../src/exchange/state";
import {alex, whitney, hunter, megan} from "../../../shared/testData";
import {
  emailInput,
  init,
  renderWithSubset,
} from "../../../../src/exchange/components/EmailTable/EmailTable";
import {init as initSnackbar} from "../../../../src/Snackbar";
import confirmStyles from '../../../../assets/styles/exchange/components/email-confirmation.module.css';
import dialogStyles from '../../../../assets/styles/exchange/components/email-dialog.module.css';

function stubExchangeApiFetch() {
  global.fetch = vi.fn(() => Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve({exchangeId: "test-exchange-id"})
  }));
}

function renderEmailTableInputs(participants) {
  const body = document.querySelector("#emailTableBody");
  for (let i = 0; i < participants.length; i++) {
    body.insertAdjacentHTML(
      "afterbegin",
      `<div class="emailDiv">
          <label for=${i}>${participants[i].name}</label>
          <input type="email" class="emailInput" maxlength="100" name=${participants[i].name} id=${i} value=${participants[i].email} required/>
        </div>
        `
    );
  }
}

function triggerEmailTableRender() {
  installGivers([{...alex}, {...whitney}]);
  assignRecipients(["Whitney", "Alex"]);
  setOrganizer();
}

function triggerEmailTableRenderWith3() {
  installGivers([{...alex}, {...whitney}, {...hunter}]);
  assignRecipients(["Whitney", "Hunter", "Alex"]);
  setOrganizer();
}

function triggerNonSecretSantaEmailTable() {
  getState().isSecretSanta = false;
  installGivers([{...alex}, {...whitney}]);
  assignRecipients(["Whitney", "Alex"]);
  setOrganizer();
}

function submitEmailForm() {
  const emailTableBody = document.getElementById("emailTableBody");
  const submitEvent = new Event("submit", {bubbles: true, cancelable: true});
  emailTableBody.dispatchEvent(submitEvent);
}

describe('emailTable', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2023, 0, 1));

  beforeAll(() => {
    initSnackbar();
    init();
  });

  beforeEach(() => {
    stubExchangeApiFetch();
    resetState();
    getState().isSecretSanta = true;
    document.querySelector("#sendResultsConfirm")?.remove();
    document.querySelector("#sendResults")?.remove();
    vi.spyOn(state, "completeExchange");
  });

  describe("reactive rendering", () => {
    it("renders on ORGANIZER_SET", () => {
      getState().isSecretSanta = true;
      installGivers([{...alex}, {...whitney}]);
      assignRecipients(["Whitney", "Alex"]);

      setOrganizer();

      shouldDisplayEmailTable("Alex", "Whitney");
    });

    it("does not render on RECIPIENTS_ASSIGNED when isSecretSanta", () => {
      getState().isSecretSanta = true;
      installGivers([{...alex}, {...whitney}]);

      assignRecipients(["Whitney", "Alex"]);

      expect(document.querySelector("#emailTable")).toBeNull();
    });

    it("does not render on RECIPIENTS_ASSIGNED when not isSecretSanta", () => {
      getState().isSecretSanta = false;
      installGivers([{...alex}, {...whitney}]);

      assignRecipients(["Whitney", "Alex"]);

      expect(document.querySelector("#emailTable")).toBeNull();
    });

    it("clears container on EXCHANGE_STARTED", () => {
      triggerEmailTableRender();
      expect(document.querySelector("#emailTable")).not.toBeNull();

      startExchange();

      expect(document.querySelector("#emailTable")).toBeNull();
    });

    it("displays dismiss button when not secret santa", () => {
      getState().isSecretSanta = false;
      installGivers([{...alex}, {...whitney}]);
      assignRecipients(["Whitney", "Alex"]);

      setOrganizer();

      expect(document.querySelector("#hideEmails")).not.toBeNull();
    });

    it("does not render dismiss button in secret santa mode", () => {
      getState().isSecretSanta = true;
      installGivers([{...alex}, {...whitney}]);
      assignRecipients(["Whitney", "Alex"]);

      setOrganizer();

      expect(document.querySelector("#hideEmails")).toBeNull();
    });

    it("includes send results button in template", () => {
      triggerEmailTableRender();

      const btn = document.querySelector("#emailTable #sendResultsBtn");
      expect(btn).not.toBeNull();
      expect(document.querySelector("#emailTable").textContent).toContain("Don't want to send out emails to everyone?");
    });
  });

  describe("submitEmails", () => {
    beforeEach(() => {
      triggerEmailTableRender();
      // Clear render-generated inputs and givers, replace with test data
      const body = document.querySelector("#emailTableBody");
      body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
      getState().participants = [];
      installParticipantNames("Alex", "Whitney", "Hunter", "Megan");
      renderEmailTableInputs([alex, whitney, hunter, megan]);

      submitEmailForm();
    });

    it('shows spinner and disables button', () => {
      const submitEmailsButton = document.querySelector("#submitEmails");
      expect(submitEmailsButton.innerHTML).toContain('class="spinner"');
      expect(submitEmailsButton.disabled).toBe(true);
    })

    it("posts exchange data to new API endpoint", () => {
      expect(global.fetch).toHaveBeenCalledWith("/.netlify/functions/api-exchange-post", expect.objectContaining({
        method: "POST",
        headers: {"Content-Type": "application/json"},
      }));
      const callArgs = global.fetch.mock.calls[0];
      const body = JSON.parse(callArgs[1].body);
      expect(body.exchangeId).toBe(getState().exchangeId);
      expect(body.isSecretSanta).toBe(getState().isSecretSanta);
      expect(body.participants.length).toBe(4);
    })

    it("does not include token in the POST body", () => {
      const callArgs = global.fetch.mock.calls[0];
      const body = JSON.parse(callArgs[1].body);
      expect(body.token).toBeUndefined();
    })

  })

  describe("submitEmails email normalization", () => {
    it("lowercases and trims emails before posting", () => {
      triggerEmailTableRender();
      const body = document.querySelector("#emailTableBody");
      body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
      getState().participants = [];
      installParticipantNames("Alex", "Whitney");
      renderEmailTableInputs([
        {name: "Alex", email: " Alex@Test.COM "},
        {name: "Whitney", email: whitney.email},
      ]);

      submitEmailForm();

      const posted = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(posted.participants.map(p => p.email).sort()).toEqual(["alex@test.com", whitney.email]);
    });
  })

  describe("submitEmails error handling", () => {
    beforeEach(() => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: false,
        status: 500,
        json: () => Promise.resolve({error: "Database connection failed"})
      }));
      triggerEmailTableRender();
      const body = document.querySelector("#emailTableBody");
      body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
      getState().participants = [];
      renderEmailTableInputs([alex, whitney]);
      installParticipantNames("Alex", "Whitney");
    });

    it("displays error snackbar when postToServer returns non-200 status", async () => {
      submitEmailForm();

      await vi.advanceTimersByTimeAsync(0);
      shouldDisplayErrorSnackbar("Aw shucks!");
    });
  });

  describe("duplicate email validation", () => {
    beforeEach(() => {
      triggerEmailTableRender();
      const body = document.querySelector("#emailTableBody");
      body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
      getState().participants = [];
      installParticipantNames("Alex", "Whitney", "Hunter");
      renderEmailTableInputs([
        {name: "Alex", email: "same@test.com"},
        {name: "Whitney", email: "same@test.com"},
        {name: "Hunter", email: hunter.email},
      ]);
    });

    it("prevents submission when emails are duplicated", () => {
      submitEmailForm();

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("shows error snackbar for duplicate emails", () => {
      submitEmailForm();

      shouldDisplayErrorSnackbar("Each participant must have a unique email address");
    });

    it("adds duplicate-email class to inputs with duplicate emails", () => {
      submitEmailForm();

      const inputs = document.querySelectorAll(".emailInput");
      // renderEmailTableInputs uses afterbegin, so DOM order is reversed: Hunter, Whitney, Alex
      expect(inputs[0].classList).not.toContain("duplicate-email");
      expect(inputs[1].classList).toContain("duplicate-email");
      expect(inputs[2].classList).toContain("duplicate-email");
    });

    it("removes duplicate-email class on input event", () => {
      submitEmailForm();
      // inputs[1] is Whitney (same@test.com) — has duplicate class
      const input = document.querySelectorAll(".emailInput")[1];
      expect(input.classList).toContain("duplicate-email");

      input.value = "different@test.com";
      input.dispatchEvent(new Event("input", {bubbles: true}));

      expect(input.classList).not.toContain("duplicate-email");
    });
  });

  describe("send results confirmation", () => {
    beforeEach(() => {
      triggerEmailTableRender();
    });

    it("shows as modal overlay on body when button clicked", () => {
      document.querySelector("#sendResultsBtn").click();

      const confirm = document.querySelector("#sendResultsConfirm");
      expect(confirm).not.toBeNull();
      expect(confirm.classList).toContain(confirmStyles.sendEmails);
      expect(confirm.textContent).toContain("We'll email the results only to you and save them in your dashboard.");
      expect(confirm.textContent).toContain("Your participants won't be emailed");
    });

    it("shows reveal warning in secret santa mode", () => {
      document.querySelector("#sendResultsBtn").click();
      expect(document.querySelector("#sendResultsConfirm").textContent).toContain("reveal all gift exchange assignments");
    });

    it("does not show reveal warning in non-secret-santa mode", () => {
      document.querySelector("#emailTable")?.remove();
      triggerNonSecretSantaEmailTable();

      document.querySelector("#sendResultsBtn").click();
      expect(document.querySelector("#sendResultsConfirm").textContent).not.toContain("reveal all gift exchange assignments");
    });

    it("Cancel dismisses the confirmation modal", () => {
      document.querySelector("#sendResultsBtn").click();
      expect(document.querySelector("#sendResultsConfirm")).not.toBeNull();

      document.querySelector("#sendResultsCancelBtn").click();

      expect(document.querySelector("#sendResultsConfirm")).toBeNull();
      expect(document.querySelector("#emailTable")).not.toBeNull();
    });

    it("is removed on EXCHANGE_STARTED", () => {
      document.querySelector("#sendResultsBtn").click();
      expect(document.querySelector("#sendResultsConfirm")).not.toBeNull();

      startExchange(false);

      expect(document.querySelector("#sendResultsConfirm")).toBeNull();
    });
  });

  describe("send results Continue button", () => {
    it("removes confirmation and calls API with assignments on Continue", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({success: true})
      }));
      triggerEmailTableRenderWith3();
      document.querySelector("#sendResultsBtn").click();
      document.querySelector("#sendResultsConfirmBtn").click();

      expect(document.querySelector("#sendResultsConfirm")).toBeNull();

      await vi.advanceTimersByTimeAsync(0);
      expect(global.fetch).toHaveBeenCalledWith(
        "/.netlify/functions/api-results-email-post",
        expect.objectContaining({method: "POST"})
      );
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body.token).toBeUndefined();
      expect(body.exchangeId).toBe(getState().exchangeId);
      expect(body.name).toBeUndefined();
      expect(body.email).toBeUndefined();
      expect(body.assignments).toEqual(getState().assignments);
    });

    it("does not render name or email inputs", () => {
      triggerEmailTableRenderWith3();
      document.querySelector("#sendResultsBtn").click();
      document.querySelector("#sendResultsConfirmBtn").click();

      expect(document.querySelector("#sendResultsName")).toBeNull();
      expect(document.querySelector("#sendResultsEmail")).toBeNull();
    });

    it("calls completeExchange with success mode on API success", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({success: true})
      }));
      triggerEmailTableRenderWith3();
      document.querySelector("#sendResultsBtn").click();
      document.querySelector("#sendResultsConfirmBtn").click();

      await vi.advanceTimersByTimeAsync(0);

      expect(state.completeExchange).toHaveBeenCalledWith("success");
    });

    it("shows error snackbar on API failure", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: false,
        status: 400,
        json: () => Promise.resolve({error: "Bad request"})
      }));
      triggerEmailTableRenderWith3();
      document.querySelector("#sendResultsBtn").click();
      document.querySelector("#sendResultsConfirmBtn").click();

      await vi.advanceTimersByTimeAsync(0);
      shouldDisplayErrorSnackbar("Bad request");
    });
  });

  it("emailInput returns correct HTML template", () => {
    getState().participants = [{name: "Alex", email: ""}, {name: "Whitney", email: ""}];
    const result = emailInput(getState().participants[0], 0);

    expect(result).toContain(`<div class="${dialogStyles.emailDiv}">`);
    expect(result).toContain('<label for=0>Alex</label>');
    expect(result).toContain('type="email"');
    expect(result).toContain('class="emailInput"');
    expect(result).toContain('maxlength="100"');
    expect(result).toContain('placeholder="Alex@example.com"');
    expect(result).toContain('name=Alex');
    expect(result).toContain('id=0');
    expect(result).toContain('required');
  });

  it("emailInput pre-fills value when participant has email", () => {
    const participant = {name: "Alex", email: alex.email};
    const result = emailInput(participant, 0);

    expect(result).toContain(`value="${alex.email}"`);
  });

  it("emailInput has empty value when participant has no email", () => {
    const participant = {name: "Alex", email: ""};
    const result = emailInput(participant, 0);

    expect(result).toContain('value=""');
  });

  describe("renderWithSubset", () => {
    const subsetParticipants = [alex];
    const subsetAssignments = [
      {giver: "Alex", recipient: "Whitney"},
    ];

    beforeEach(() => {
      document.querySelector("#emailTable")?.remove();
      document.querySelector("#failedEmails")?.remove();
    });

    it("renders an email table with the subset participants", () => {
      renderWithSubset(subsetParticipants, subsetAssignments);

      const table = document.querySelector("#emailTable");
      expect(table).not.toBeNull();
      expect(table.textContent).toContain("Alex");
    });

    it("uses a single column for 10 or fewer participants", () => {
      const participants = Array.from({length: 10}, (_, i) => ({name: `P${i}`}));
      renderWithSubset(participants, []);

      expect(document.querySelector("#emailTable").classList.contains(dialogStyles.twoColumn)).toBe(false);
    });

    it("uses two columns for more than 10 participants", () => {
      const participants = Array.from({length: 11}, (_, i) => ({name: `P${i}`}));
      renderWithSubset(participants, []);

      expect(document.querySelector("#emailTable").classList.contains(dialogStyles.twoColumn)).toBe(true);
      expect(document.querySelectorAll(`#emailTable .${dialogStyles.emailFields} .emailInput`).length).toBe(11);
    });

    it("does not show the Send Me the Results section", () => {
      renderWithSubset(subsetParticipants, subsetAssignments);

      expect(document.querySelector("#sendResultsBtn")).toBeNull();
    });

    it("does not show the Dismiss button", () => {
      renderWithSubset(subsetParticipants, subsetAssignments);

      const dismissBtn = document.querySelector("#hideEmails");
      expect(dismissBtn === null || dismissBtn.style.display === "none").toBe(true);
    });

    it("submits to api-giver-retry-post on submit", () => {
      renderWithSubset(subsetParticipants, subsetAssignments);

      const emailTableBody = document.getElementById("emailTableBody");
      const submitEvent = new Event("submit", {bubbles: true, cancelable: true});
      emailTableBody.dispatchEvent(submitEvent);

      expect(global.fetch).toHaveBeenCalledWith(
        "/.netlify/functions/api-giver-retry-post",
        expect.objectContaining({method: "POST"})
      );
    });

    describe("submitting corrections", () => {
      async function submitWithNewAlexEmail(email, response) {
        global.fetch = vi.fn(() => Promise.resolve(response));
        renderWithSubset([alex, whitney], [
          {giver: "Alex", recipient: "Whitney"},
          {giver: "Whitney", recipient: "Alex"},
        ]);
        document.querySelector("#emailTable .emailInput[name=Alex]").value = email;
        document.querySelector("#emailTableBody").dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
        await vi.advanceTimersByTimeAsync(0);
      }

      it("sends the changed address as a correction and retries only the listed participants", async () => {
        await submitWithNewAlexEmail("Alex@Fixed.com", {ok: true, status: 200, json: async () => ({emailsFailed: []})});

        const body = JSON.parse(global.fetch.mock.calls[0][1].body);
        expect(body).toEqual({
          exchangeId: getState().exchangeId,
          participantEmails: [alex.email, whitney.email],
          corrections: [{from: alex.email, to: "alex@fixed.com"}],
        });
      });

      it("lets the organizer submit again after the server rejects a correction", async () => {
        await submitWithNewAlexEmail("hunter@test.com", {
          ok: false, status: 400, json: async () => ({error: "Each participant must have a unique email address"}),
        });

        const submitBtn = document.querySelector("#submitEmails");
        expect(submitBtn.disabled).toBe(false);
        expect(submitBtn.textContent).toBe("Submit Emails");
      });

      it("shows the corrected address as undeliverable when it also bounces", async () => {
        await submitWithNewAlexEmail("alex@fixed.co", {
          ok: true, status: 200,
          json: async () => ({emailsFailed: ["alex@fixed.co"], undeliverableEmails: ["alex@fixed.co"]}),
        });

        expect(document.querySelector("#failedEmails").textContent).toContain("alex@fixed.co");
        document.querySelector("#backToEmailsBtn").click();
        expect(document.querySelector("#emailTable .emailInput").value).toBe("alex@fixed.co");
        expect(document.querySelector("#failedEmails")).toBeNull();
      });
    });

    it("calls completeExchange with success when subset emails all succeed", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({sent: 1, total: 1, emailsFailed: []})
      }));
      renderWithSubset(subsetParticipants, subsetAssignments);

      const emailTableBody = document.getElementById("emailTableBody");
      emailTableBody.dispatchEvent(new Event("submit", {bubbles: true, cancelable: true}));
      await vi.advanceTimersByTimeAsync(0);

      expect(state.completeExchange).toHaveBeenCalledWith("success");
    });
  });

  it("hideEmailTable hides the table and button", () => {
    triggerNonSecretSantaEmailTable();
    const table = document.querySelector("#emailTable");

    click("#hideEmails");

    expect(table.classList).toContain("hide");
    expect(table.classList).not.toContain("show");

    vi.advanceTimersByTime(500);

    expect(document.querySelector("#emailTable")).toBeNull();
  });

  it("hides email table when all emails sent", async () => {
    global.fetch = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: []})
    }));
    triggerEmailTableRender();
    const body = document.querySelector("#emailTableBody");
    body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
    getState().participants = [];
    renderEmailTableInputs([alex, whitney]);
    installParticipantNames("Alex", "Whitney");

    submitEmailForm();

    const table = document.querySelector("#emailTable");
    await vi.advanceTimersByTimeAsync(0);
    expect(table.classList).toContain("hide");
    vi.advanceTimersByTime(500);
    expect(document.querySelector("#emailTable")).toBeNull();
  });

  it("calls completeExchange with success mode when all emails sent", async () => {
    global.fetch = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: []})
    }));
    triggerEmailTableRender();
    const body = document.querySelector("#emailTableBody");
    body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
    getState().participants = [];
    renderEmailTableInputs([alex, whitney]);
    installParticipantNames("Alex", "Whitney");

    submitEmailForm();
    await vi.advanceTimersByTimeAsync(0);

    expect(state.completeExchange).toHaveBeenCalledWith("success");
  });

  describe("failed emails", () => {
    beforeEach(() => {
      document.querySelector("#failedEmails")?.remove();
    });

    function clearAndRenderInputs(participants) {
      const body = document.querySelector("#emailTableBody");
      body.querySelectorAll(`.${dialogStyles.emailDiv}`).forEach(el => el.remove());
      getState().participants = [];
      renderEmailTableInputs(participants);
      installParticipantNames(...participants.map(p => p.name));
    }

    it("shows failed emails component when some emails fail", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
      }));
      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);

      submitEmailForm();

      await vi.advanceTimersByTimeAsync(0);
      const failedEl = document.querySelector("#failedEmails");
      expect(failedEl).not.toBeNull();
      expect(failedEl.textContent).toContain(alex.email);
      expect(failedEl.textContent).toContain("recipient search");
    });

    it("removes failed emails on retry success", async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({sent: 1, total: 1, emailsFailed: []})
        });

      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();

      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector("#retryEmailsBtn")).not.toBeNull();
      document.querySelector("#retryEmailsBtn").click();

      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector("#failedEmails")).toBeNull();
    });

    it("removes failed emails on retry failure", async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          json: () => Promise.resolve({error: "Server error"})
        });

      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();

      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector("#retryEmailsBtn")).not.toBeNull();
      document.querySelector("#retryEmailsBtn").click();

      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector("#failedEmails")).toBeNull();
    });

    it("calls completeExchange with success mode when retry succeeds", async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({sent: 1, total: 1, emailsFailed: []})
        });

      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();
      await vi.advanceTimersByTimeAsync(0);

      document.querySelector("#retryEmailsBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(state.completeExchange).toHaveBeenCalledWith("success");
    });

    it("calls completeExchange with error mode on retry failure", async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 500,
          json: () => Promise.resolve({error: "Server error"})
        });

      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();
      await vi.advanceTimersByTimeAsync(0);

      document.querySelector("#retryEmailsBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(state.completeExchange).toHaveBeenCalledWith("error");
    });

    it("calls completeExchange with results mode on final failure View Results click", async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({sent: 0, total: 1, emailsFailed: [alex.email]})
        });

      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();
      await vi.advanceTimersByTimeAsync(0);

      document.querySelector("#retryEmailsBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      const viewResultsBtn = document.querySelector("#viewResultsBtn");
      expect(viewResultsBtn).not.toBeNull();

      viewResultsBtn.click();

      expect(state.completeExchange).toHaveBeenCalledWith("results");
    });

    it("shows updated failed emails when retry partially fails", async () => {
      global.fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email, whitney.email]})
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: () => Promise.resolve({sent: 1, total: 2, emailsFailed: [whitney.email]})
        });

      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();

      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector("#retryEmailsBtn")).not.toBeNull();

      const failedEl = document.querySelector("#failedEmails");
      expect(failedEl.textContent).toContain(alex.email);
      expect(failedEl.textContent).toContain(whitney.email);

      document.querySelector("#retryEmailsBtn").click();

      await vi.advanceTimersByTimeAsync(0);
      const updatedFailed = document.querySelector("#failedEmails");
      expect(updatedFailed).not.toBeNull();
      expect(updatedFailed.textContent).toContain(whitney.email);
      expect(updatedFailed.textContent).not.toContain(alex.email);
    });

    it("removes failed emails on EXCHANGE_STARTED", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({exchangeId: "test-id", participants: [], emailsFailed: [alex.email]})
      }));
      triggerEmailTableRender();
      clearAndRenderInputs([alex, whitney]);
      submitEmailForm();

      await vi.advanceTimersByTimeAsync(0);
      expect(document.querySelector("#failedEmails")).not.toBeNull();

      startExchange(false);

      expect(document.querySelector("#failedEmails")).toBeNull();
    });
  });

  describe("focus", () => {
    it("moves to the first email field when the modal opens", () => {
      triggerEmailTableRender();

      expect(document.activeElement).toBe(document.querySelector("#emailTable .emailInput"));
    });

    it("moves to the first email field when asked to correct addresses", () => {
      renderWithSubset([{...whitney}], [{giver: "Whitney", recipient: "Alex"}]);

      expect(document.activeElement).toBe(document.querySelector("#emailTable .emailInput"));
    });
  });

  describe("closing with the keyboard", () => {
    function pressEscape() {
      document.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
    }

    it("dismisses on Escape when there is a Dismiss button", () => {
      triggerNonSecretSantaEmailTable();

      pressEscape();

      expect(document.querySelector("#emailTable").classList).toContain("hide");
    });

    it("stays open on Escape in Secret Santa mode, which has no Dismiss button", () => {
      getState().isSecretSanta = true;
      triggerEmailTableRender();

      pressEscape();

      expect(document.querySelector("#emailTable").classList).toContain("show");
    });

    it("returns focus to Email Results when dismissed", () => {
      document.body.insertAdjacentHTML("beforeend", `<button id="email-results-btn">Email Results</button>`);
      triggerNonSecretSantaEmailTable();

      click("#hideEmails");

      expect(document.activeElement.id).toBe("email-results-btn");
      document.querySelector("#email-results-btn").remove();
    });
  });

  it("lets a failed submit be retried", async () => {
    triggerEmailTableRender();
    global.fetch = vi.fn(() => Promise.resolve({ok: false, status: 400, json: () => Promise.resolve({error: "Nope"})}));

    submitEmailForm();
    await vi.waitFor(() => shouldDisplayErrorSnackbar("Nope"));

    const submit = document.querySelector("#submitEmails");
    expect(submit.disabled).toBe(false);
    expect(submit.textContent).toBe("Submit Emails");
  });
})
