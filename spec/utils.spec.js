import {beforeEach, describe, expect, it} from "vitest";
import {clearLoadingState, escape, escapeAttr, removeEventListener, setLoadingState} from "../src/utils";

describe('escape', () => {
  it('escapes HTML special characters', () => {
    expect(escape("<script>alert('xss')</script>")).toBe("&lt;script&gt;alert('xss')&lt;/script&gt;");
  });

  it('returns empty string for empty input', () => {
    expect(escape("")).toBe("");
  });

  it('passes through safe strings unchanged', () => {
    expect(escape("Hello World")).toBe("Hello World");
  });
});

describe('escapeAttr', () => {
  it('escapes ampersands', () => {
    expect(escapeAttr("a&b")).toBe("a&amp;b");
  });

  it('escapes single quotes', () => {
    expect(escapeAttr("it's")).toBe("it&#39;s");
  });

  it('escapes double quotes', () => {
    expect(escapeAttr('say "hi"')).toBe("say &quot;hi&quot;");
  });

  it('escapes angle brackets', () => {
    expect(escapeAttr("<script>")).toBe("&lt;script&gt;");
  });
});

describe("removeEventListener", () => {
  it("does not throw when selector matches no element", () => {
    expect(() => removeEventListener("#nonexistent", "click", () => {})).not.toThrow();
  });
});

describe("loading state", () => {
  let btn;

  beforeEach(() => {
    document.body.innerHTML = `<button id="save">Save</button><button id="other">Other</button>`;
    btn = document.querySelector("#save");
  });

  // Browsers move focus to the body when the focused button is disabled; jsdom doesn't.
  function dropFocus() {
    document.querySelector("#other").focus();
    document.activeElement.blur();
  }

  it("names the spinner so the button isn't read as blank", () => {
    setLoadingState("#save");

    expect(btn.querySelector('[role="img"]').getAttribute("aria-label")).toBe("Loading");
  });

  it("gives focus back to the button that lost it by being disabled", () => {
    btn.focus();
    setLoadingState("#save");
    dropFocus();

    clearLoadingState("#save");

    expect(document.activeElement).toBe(btn);
  });

  it("leaves focus alone if it has moved somewhere else", () => {
    btn.focus();
    setLoadingState("#save");
    document.querySelector("#other").focus();

    clearLoadingState("#save");

    expect(document.activeElement.id).toBe("other");
  });
});
