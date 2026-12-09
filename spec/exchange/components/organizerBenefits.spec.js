import {describe, expect, it} from "vitest";
import {organizerBenefitsTemplate} from "../../../src/exchange/components/organizerBenefits.js";

function benefits(mode) {
  const div = document.createElement("div");
  div.innerHTML = organizerBenefitsTemplate(mode);
  return {
    intro: div.querySelector("p").textContent,
    items: [...div.querySelectorAll("li")].map(li => li.textContent),
  };
}

describe("organizerBenefitsTemplate", () => {
  it.each(["link", "secret-santa", "quick-match"])("%s: introduces what saving with your email gets you", (mode) => {
    expect(benefits(mode).intro).toBe("Saving it with your email lets you:");
  });

  it.each(["link", "secret-santa", "quick-match"])("%s: offers reuse next year and a note from me", (mode) => {
    const {items} = benefits(mode);
    expect(items.some(i => i.includes("next year"))).toBe(true);
    expect(items.some(i => i.includes("short note from me"))).toBe(true);
  });

  it("link: lists who has drawn, getting the link back and looking up a forgotten draw", () => {
    expect(benefits("link").items).toEqual([
      "See who has drawn a name and who still needs to",
      "Get your share link back anytime, so you can send it out again",
      "Look up who someone drew if they forget, kept blurred until you reveal it",
      "Reuse the same names and households next year",
      "Get a short note from me with your link and how it all works",
    ]);
  });

  it("secret-santa: lists helping lost emails and participant lookups", () => {
    expect(benefits("secret-santa").items).toEqual([
      "See the results anytime, kept blurred until you reveal them, so you can help anyone who lost their email",
      "Let everyone look up who they drew and share wishlists and shipping details in their dashboard",
      "Reuse the same names and households next year",
      "Get a short note from me with tips for running your exchange",
    ]);
  });

  it("quick-match: lists seeing results and reuse, without promising link or participant lookups", () => {
    const {items} = benefits("quick-match");
    expect(items).toEqual([
      "See the results anytime in your dashboard",
      "Reuse the same names and households next year",
      "Get a short note from me with tips for running your exchange",
    ]);
  });
});
