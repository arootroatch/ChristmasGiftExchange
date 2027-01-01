import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import * as snackbar from "../src/Snackbar";
import {shouldDisplayErrorSnackbar, shouldDisplaySuccessSnackbar} from "./shared/specHelper";

describe("snackbar", () => {
  let bar;

  beforeEach(() => {
    document.querySelector("#snackbar")?.remove();
    snackbar.init();
    bar = document.querySelector("#snackbar");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("showError", () => {
    it("displays the error message", () => {
      snackbar.showError("Something went wrong");
      expect(bar.textContent).toBe("Something went wrong");
    });

    it("styles with error colors", () => {
      snackbar.showError("Something went wrong");
      shouldDisplayErrorSnackbar("Something went wrong");
    });

    it("replaces hidden class with show class", () => {
      snackbar.showError("Something went wrong");
      expect(bar.classList).toContain("show");
      expect(bar.classList).not.toContain("hidden");
    });

    it("stays up long enough to read", () => {
      snackbar.showError("Something went wrong");
      vi.advanceTimersByTime(19999);
      expect(bar.classList).not.toContain("hide");
    });

    it("fades out after 20 seconds", () => {
      snackbar.showError("Something went wrong");
      vi.advanceTimersByTime(20000);
      expect(bar.classList).toContain("hide");
      vi.advanceTimersByTime(500);
      expect(bar.classList).toContain("hidden");
      expect(bar.classList).not.toContain("show");
      expect(bar.classList).not.toContain("hide");
    });

    it("can be dismissed early", () => {
      snackbar.showError("Something went wrong");
      bar.querySelector("button").click();
      expect(bar.classList).toContain("hidden");
      expect(bar.classList).not.toContain("show");
    });

    it("gives focus back when dismissed", () => {
      document.body.insertAdjacentHTML("beforeend", `<input id="field">`);
      document.querySelector("#field").focus();
      snackbar.showError("Something went wrong");
      bar.querySelector("button").focus();
      bar.querySelector("button").click();
      expect(document.activeElement.id).toBe("field");
      document.querySelector("#field").remove();
    });

    it("gets its full time even if an earlier message was about to fade", () => {
      snackbar.showSuccess("Saved");
      vi.advanceTimersByTime(4000);
      snackbar.showError("Something went wrong");
      vi.advanceTimersByTime(2000);
      expect(bar.classList).toContain("show");
      expect(bar.classList).not.toContain("hide");
    });
  });

  describe("screen reader announcements", () => {
    it("is inside a live region that exists before any message does", () => {
      expect(bar.parentElement.hasAttribute("aria-live")).toBe(true);
    });

    it("interrupts for errors but not for successes", () => {
      snackbar.showError("Something went wrong");
      expect(bar.parentElement.getAttribute("aria-live")).toBe("assertive");

      snackbar.showSuccess("Saved");
      expect(bar.parentElement.getAttribute("aria-live")).toBe("polite");
    });
  });

  describe("init", () => {
    it("displays snackbar error from sessionStorage", () => {
      sessionStorage.setItem("snackbarError", "Test error message");

      snackbar.init();

      shouldDisplayErrorSnackbar("Test error message");
    });

    it("removes snackbarError from sessionStorage after displaying", () => {
      sessionStorage.setItem("snackbarError", "Test error message");

      snackbar.init();

      expect(sessionStorage.getItem("snackbarError")).toBeNull();
    });

    it("does not show snackbar when no error in sessionStorage", () => {
      snackbar.init();

      expect(bar.textContent).toBe("");
      expect(bar.classList).toContain("hidden");
    });
  });

  describe("showSuccess", () => {
    it("displays the success message", () => {
      snackbar.showSuccess("Names generated!");
      expect(bar.textContent).toBe("Names generated!");
    });

    it("styles with success colors", () => {
      snackbar.showSuccess("Names generated!");
      shouldDisplaySuccessSnackbar("Names generated!");
    });

    it("replaces hidden class with show class", () => {
      snackbar.showSuccess("Names generated!");
      expect(bar.classList).toContain("show");
      expect(bar.classList).not.toContain("hidden");
    });

    it("adds hide class after 5 seconds", () => {
      snackbar.showSuccess("Names generated!");
      vi.advanceTimersByTime(5000);
      expect(bar.classList).toContain("hide");
    });

    it("replaces show with hidden and removes hide after 5.5 seconds", () => {
      snackbar.showSuccess("Names generated!");
      vi.advanceTimersByTime(5500);
      expect(bar.classList).toContain("hidden");
      expect(bar.classList).not.toContain("show");
      expect(bar.classList).not.toContain("hide");
    });
  });
});