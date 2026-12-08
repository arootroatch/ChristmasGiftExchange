import styles from '../../../assets/styles/exchange/components/organizer-benefits.module.css';

// mode: 'link' | 'secret-santa' | 'quick-match'
const reuse = "Reuse the same names and households next year";
const tipsNote = "Get a short note from me with tips for running your exchange";

const benefitsByMode = {
  "link": [
    "See who has drawn a name and who still needs to",
    "Get your share link back anytime, so you can send it out again",
    "Look up who someone drew if they forget, kept blurred until you reveal it",
    reuse,
    "Get a short note from me with your link and how it all works",
  ],
  "secret-santa": [
    "See the results anytime, kept blurred until you reveal them, so you can help anyone who lost their email",
    "Let everyone look up who they drew and share wishlists and shipping details in their dashboard",
    reuse,
    tipsNote,
  ],
  "quick-match": [
    "See the results anytime in your dashboard",
    reuse,
    tipsNote,
  ],
};

export function organizerBenefitsTemplate(mode) {
  return `<div class="${styles.benefits}">
    <p class="${styles.intro}">Saving it with your email lets you:</p>
    <ul class="${styles.list}">${benefitsByMode[mode].map(b => `<li>${b}</li>`).join("")}</ul>
  </div>`;
}
