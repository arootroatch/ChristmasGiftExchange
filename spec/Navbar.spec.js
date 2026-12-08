import {describe, it, expect, vi, beforeEach} from "vitest";

vi.mock("../src/session.js", () => ({
  getSessionUser: vi.fn(() => null),
  clearSession: vi.fn(),
}));

import {getSessionUser} from "../src/session.js";

describe("Navbar", () => {
  let init;

  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = '<div id="container"></div>';
    getSessionUser.mockReturnValue(null);
    globalThis.fetch = vi.fn(() => Promise.resolve({ok: true}));

    const mod = await import("../src/exchange/components/Navbar.js");
    init = mod.init;
  });

  it("renders the navbar before #container", () => {
    init();

    expect(document.getElementById("container").previousElementSibling.id).toBe("navbar");
  });

  it("renders navbar with site title link", () => {
    init();

    const navbar = document.getElementById("navbar");
    expect(navbar).not.toBeNull();
    expect(navbar.textContent).toContain("Gift Exchange Generator");
  });

  it("renders favicon image", () => {
    init();

    const img = document.querySelector("#navbar img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe("/favicon-32x32.png");
  });

  it("site title links to home page", () => {
    init();

    const link = document.querySelector("#navbar a");
    expect(link.getAttribute("href")).toBe("/");
  });

  it.each([
    ["logged out", null],
    ["logged in", {name: "Alice", email: "alice@test.com"}],
  ])("renders a Buy Me a Coffee link that opens in a new tab when %s", (_, user) => {
    getSessionUser.mockReturnValue(user);
    init();

    const link = document.querySelector('#navbar a[href="https://buymeacoffee.com/arootroatch"]');
    expect(link).not.toBeNull();
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener");
    expect(link.getAttribute("aria-label")).toBe("Buy me a coffee");
  });

  it("shows the Buy Me a Coffee cup logo in the coffee link", () => {
    init();

    const logo = document.querySelector('#navbar a[href="https://buymeacoffee.com/arootroatch"] img');
    expect(logo.getAttribute("src")).toBe("https://cdn.buymeacoffee.com/buttons/bmc-new-btn-logo.svg");
    expect(logo.getAttribute("alt")).toBe("");
  });

  it("does not render user info when not logged in", () => {
    init();

    expect(document.getElementById("navbar-logout")).toBeNull();
  });

  it("renders user name when logged in", () => {
    getSessionUser.mockReturnValue({name: "Alice", email: "alice@test.com"});
    init();

    const navbar = document.getElementById("navbar");
    expect(navbar.textContent).toContain("Alice");
  });

  it("renders logout button when logged in", () => {
    getSessionUser.mockReturnValue({name: "Alice", email: "alice@test.com"});
    init();

    expect(document.getElementById("navbar-logout")).not.toBeNull();
  });

  it("calls logout endpoint on click", async () => {
    getSessionUser.mockReturnValue({name: "Alice", email: "alice@test.com"});
    init();

    document.getElementById("navbar-logout").click();
    await new Promise(r => setTimeout(r, 0));

    expect(fetch).toHaveBeenCalledWith(
      "/.netlify/functions/api-auth-logout-post",
      expect.objectContaining({method: "POST"})
    );
  });

  it("calls clearSession after logout", async () => {
    const {clearSession} = await import("../src/session.js");
    getSessionUser.mockReturnValue({name: "Alice", email: "alice@test.com"});
    init();

    document.getElementById("navbar-logout").click();
    await new Promise(r => setTimeout(r, 0));

    expect(clearSession).toHaveBeenCalled();
  });

  it("removes navbar after logout", async () => {
    getSessionUser.mockReturnValue({name: "Alice", email: "alice@test.com"});
    init();

    document.getElementById("navbar-logout").click();
    await new Promise(r => setTimeout(r, 0));

    expect(document.getElementById("navbar")).toBeNull();
  });
});
