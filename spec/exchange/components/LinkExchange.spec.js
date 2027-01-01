import {beforeAll, beforeEach, describe, expect, it, vi} from "vitest";
import {resetState, installGivers, shouldSelect, shouldNotSelect} from "../../shared/specHelper";
import {assignRecipients, getState, startExchange} from "../../../src/exchange/state";
import * as state from "../../../src/exchange/state";
import {alex, whitney} from "../../shared/testData";
import {init} from "../../../src/exchange/components/LinkExchange";
import {init as initSnackbar} from "../../../src/Snackbar";
import {getSessionUser} from "../../../src/session.js";
import dialogStyles from "../../../assets/styles/exchange/components/email-dialog.module.css";

vi.mock("../../../src/session.js", () => ({
  getSessionUser: vi.fn(() => null),
  setSessionUser: vi.fn(),
}));

function triggerLinkAssign() {
  getState().isSecretSanta = true;
  getState().isLinkMode = true;
  installGivers([{...alex}, {...whitney}]);
  assignRecipients(["Whitney", "Alex"]);
}

function triggerNonLinkSecretSantaAssign() {
  getState().isSecretSanta = true;
  getState().isLinkMode = false;
  installGivers([{...alex}, {...whitney}]);
  assignRecipients(["Whitney", "Alex"]);
}

describe("LinkExchange", () => {
  vi.useFakeTimers();

  beforeAll(() => {
    initSnackbar();
    init();
  });

  beforeEach(() => {
    resetState();
    document.querySelector("#linkExchangeContainer")?.remove();
    vi.spyOn(state, "completeExchange");
    getSessionUser.mockReturnValue(null);
  });

  it("renders the save prompt on RECIPIENTS_ASSIGNED when isLinkMode", () => {
    triggerLinkAssign();
    shouldSelect("#linkExchangeContainer");
  });

  it("lists what saving with your email gets you in Names from a Hat", () => {
    triggerLinkAssign();

    const prompt = document.querySelector("#linkExchangeContainer");
    expect(prompt.textContent).toContain("Saving it with your email lets you:");
    expect(prompt.textContent).toContain("Get your share link back anytime");
    expect(prompt.textContent).toContain("See who has drawn a name");
  });

  const postedBody = () => JSON.parse(global.fetch.mock.calls
    .find(([url]) => url === "/.netlify/functions/api-link-exchange-post")[1].body);

  it("does not render when isSecretSanta but not isLinkMode", () => {
    triggerNonLinkSecretSantaAssign();
    shouldNotSelect("#linkExchangeContainer");
  });

  it("is removed on EXCHANGE_STARTED", () => {
    triggerLinkAssign();
    shouldSelect("#linkExchangeContainer");

    startExchange();

    shouldNotSelect("#linkExchangeContainer");
  });

  describe("No thanks path", () => {
    beforeEach(() => {
      triggerLinkAssign();
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({exchangeId: getState().exchangeId}),
      }));
    });

    it("posts to api-link-exchange-post without showing the auth gate", async () => {
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(global.fetch).toHaveBeenCalledWith(
        "/.netlify/functions/api-link-exchange-post",
        expect.objectContaining({method: "POST"})
      );
      expect(document.querySelector("#auth-email")).toBeNull();
    });

    it("tells the server not to save it for the organizer", async () => {
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(postedBody().saveForOrganizer).toBe(false);
    });

    it("calls completeExchange('link') on success", async () => {
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(state.completeExchange).toHaveBeenCalledWith("link");
    });

    it("removes the container on success", async () => {
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      shouldNotSelect("#linkExchangeContainer");
    });

    it("ignores a second click while the first request is in flight", async () => {
      document.querySelector("#linkSaveNoBtn").click();
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it("only shows a spinner on the clicked button, not the sibling", () => {
      document.querySelector("#linkSaveNoBtn").click();

      const clicked = document.querySelector("#linkSaveNoBtn");
      const sibling = document.querySelector("#linkSaveYesBtn");
      expect(clicked.querySelector(".spinner")).not.toBeNull();
      expect(sibling.querySelector(".spinner")).toBeNull();
      expect(sibling.disabled).toBe(true);
    });

    it("re-enables the buttons and allows retry after a failed request", async () => {
      global.fetch = vi.fn(() => Promise.resolve({
        ok: false, status: 400, json: () => Promise.resolve({error: "nope"}),
      }));
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      global.fetch = vi.fn(() => Promise.resolve({
        ok: true, status: 200, json: () => Promise.resolve({exchangeId: getState().exchangeId}),
      }));
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(state.completeExchange).toHaveBeenCalledWith("link");
    });
  });

  describe("Yes, save it path", () => {
    beforeEach(() => {
      triggerLinkAssign();
    });

    it("shows the same organizer gate as the other modes, with its own heading", () => {
      document.querySelector("#linkSaveYesBtn").click();

      const gate = document.querySelector("#organizerFormContainer");
      expect(gate.classList.contains(dialogStyles.organizerFormContainer)).toBe(true);
      expect(gate.querySelector("h2").textContent).toBe("Verify your email to save this exchange");
      shouldNotSelect("#linkExchangeContainer");
    });

    it("removes the gate when a new exchange starts", () => {
      document.querySelector("#linkSaveYesBtn").click();
      startExchange(true, {isLinkMode: true});

      shouldNotSelect("#organizerFormContainer");
    });

    it("offers the save prompt again if saving fails after verifying", async () => {
      document.querySelector("#linkSaveYesBtn").click();
      global.fetch = vi.fn()
        .mockResolvedValueOnce({ok: true, status: 200, json: () => Promise.resolve({sent: true})})
        .mockResolvedValueOnce({ok: true, status: 200, json: () => Promise.resolve({success: true, name: "Alex"})})
        .mockResolvedValueOnce({ok: false, status: 400, json: () => Promise.resolve({error: "nope"})});

      document.querySelector("#auth-name").value = "Alex";
      document.querySelector("#auth-email").value = "alex@test.com";
      document.querySelector("#auth-send-code").click();
      await vi.advanceTimersByTimeAsync(0);
      document.querySelector("#auth-code").value = "123456";
      document.querySelector("#auth-verify-code").click();
      await vi.advanceTimersByTimeAsync(0);

      shouldNotSelect("#organizerFormContainer");
      expect(document.querySelector("#linkSaveYesBtn").disabled).toBe(false);
      expect(document.querySelector("#linkSaveNoBtn").disabled).toBe(false);
    });

    it("shows the auth gate instead of posting immediately", () => {
      document.querySelector("#linkSaveYesBtn").click();

      expect(document.querySelector("#auth-email")).not.toBeNull();
    });

    it("posts to api-link-exchange-post after successful verification", async () => {
      document.querySelector("#linkSaveYesBtn").click();
      global.fetch = vi.fn()
        .mockResolvedValueOnce({ok: true, status: 200, json: () => Promise.resolve({})}) // auth-code-post
        .mockResolvedValueOnce({ok: true, status: 200, json: () => Promise.resolve({})}) // auth-verify-post
        .mockResolvedValueOnce({ok: true, status: 200, json: () => Promise.resolve({exchangeId: getState().exchangeId})}); // link-exchange-post

      document.querySelector("#auth-name").value = "Alex";
      document.querySelector("#auth-email").value = "alex@test.com";
      document.querySelector("#auth-send-code").click();
      await vi.advanceTimersByTimeAsync(0);

      document.querySelector("#auth-code").value = "123456";
      document.querySelector("#auth-verify-code").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(global.fetch).toHaveBeenNthCalledWith(3,
        "/.netlify/functions/api-link-exchange-post",
        expect.objectContaining({method: "POST"})
      );
      expect(state.completeExchange).toHaveBeenCalledWith("link");
    });
  });

  describe("authenticated user bypass", () => {
    beforeEach(() => {
      triggerLinkAssign();
      getSessionUser.mockReturnValue({name: "Alex", email: "alex@test.com"});
      global.fetch = vi.fn(() => Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({exchangeId: getState().exchangeId}),
      }));
    });

    it("skips the auth gate and posts directly when a session already exists", async () => {
      document.querySelector("#linkSaveYesBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(document.querySelector("#auth-email")).toBeNull();
      expect(global.fetch).toHaveBeenCalledWith(
        "/.netlify/functions/api-link-exchange-post",
        expect.objectContaining({method: "POST"})
      );
      expect(state.completeExchange).toHaveBeenCalledWith("link");
    });

    it("tells the server to save it for the organizer on Yes", async () => {
      document.querySelector("#linkSaveYesBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(postedBody().saveForOrganizer).toBe(true);
    });

    it("does not save it for a signed-in organizer who clicks No thanks", async () => {
      document.querySelector("#linkSaveNoBtn").click();
      await vi.advanceTimersByTimeAsync(0);

      expect(postedBody().saveForOrganizer).toBe(false);
    });
  });

  it("moves focus to the save prompt when it opens", () => {
    triggerLinkAssign();

    expect(document.activeElement).toBe(document.querySelector("#linkExchangeContainer"));
  });
});
