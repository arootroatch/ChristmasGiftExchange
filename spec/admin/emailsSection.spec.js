import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import * as snackbar from '../../src/Snackbar.js';
import {render} from '../../src/admin/emailsSection.js';

const json = (body, status = 200) => ({ok: status < 400, status, json: async () => body});
const template = (name, label) => ({name, label});
const assignment = template('secret-santa', 'Recipient assignment');
const summary = template('results-summary', 'Results summary');

const jane = {_id: 'u1', name: 'Jane', email: 'jane@gmial.com'};
const newest = {exchangeId: 'ex-2', createdAt: '2026-12-20T12:00:00Z', mode: 'secret-santa', organizerName: 'Sam', templates: [assignment]};
const older = {exchangeId: 'ex-1', createdAt: '2025-12-01T12:00:00Z', mode: 'results-only', organizerName: 'Jane', templates: [summary]};

const $ = selector => document.querySelector(selector);
const flush = () => new Promise(r => setTimeout(r, 0));

let routes;

// Each route is a function of the request, so a test can override just the one it cares about.
function stubFetch(overrides = {}) {
  routes = {
    users: () => json({users: [jane, {_id: 'u2', name: 'Bob', email: 'bob@x.com'}]}),
    options: () => json({user: jane, exchanges: [newest, older]}),
    preview: ({params}) => json({
      subject: `Subject ${params.get('template')}`,
      html: `<p>${params.get('userId')} ${params.get('exchangeId')}</p>`,
      ...(params.get('email') && {correction: {action: 'update', exchangeCount: 1}}),
    }),
    post: ({body}) => json({success: true, userId: body.userId, email: body.email, correction: 'none'}),
    ...overrides,
  };
  globalThis.fetch = vi.fn(async (url, options) => {
    const params = new URLSearchParams(url.split('?')[1]);
    if (url.includes('api-admin-users-get')) return routes.users({params});
    if (url.includes('api-admin-email-options-get')) return routes.options({params});
    if (url.includes('api-admin-email-preview-get')) return routes.preview({params});
    if (url.includes('api-admin-email-post')) return routes.post({body: JSON.parse(options.body)});
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

const posts = () => fetch.mock.calls.filter(([url]) => url.includes('api-admin-email-post')).map(([, o]) => JSON.parse(o.body));
const previewReady = () => vi.waitFor(() => expect($('#emails-send').disabled).toBe(false));

async function openEmails() {
  render($('#section-emails'));
  await vi.waitFor(() => expect($('[data-email-user-id="u1"]')).not.toBeNull());
}

async function selectJane() {
  await openEmails();
  $('[data-email-user-id="u1"]').click();
  await vi.waitFor(() => expect($('#emails-send')).not.toBeNull());
  await previewReady();
}

function change(selector, value) {
  $(selector).value = value;
  $(selector).dispatchEvent(new Event('change', {bubbles: true}));
}

function typeAddress(value) {
  $('#emails-to').value = value;
  $('#emails-to').dispatchEvent(new Event('input', {bubbles: true}));
}

async function askToChangeAddress(value = 'jane@gmail.com') {
  typeAddress(value);
  $('#emails-send').click();
  await vi.waitFor(() => expect($('#emails-confirm').hidden).toBe(false));
}

describe('emailsSection', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="section-emails"></div>';
    snackbar.init();
    stubFetch();
  });

  afterEach(() => vi.unstubAllGlobals());

  describe('choosing an email', () => {
    it("selecting a person previews the newest exchange's first template", async () => {
      await selectJane();
      expect($('#emails-exchange').selectedOptions[0].textContent).toContain('Secret Santa');
      expect($('#emails-exchange').selectedOptions[0].textContent).toContain('organized by Sam');
      expect($('#emails-subject').textContent).toBe('Subject secret-santa');
      expect($('#emails-preview').getAttribute('srcdoc')).toBe('<p>u1 ex-2</p>');
      expect($('#emails-preview').getAttribute('sandbox')).toBe('');
      expect($('#emails-to').value).toBe('jane@gmial.com');
      expect($('#emails-send').textContent).toBe('Send');
    });

    it('only lists the templates for the selected exchange', async () => {
      await selectJane();
      expect([...$('#emails-template').options].map(o => o.textContent)).toEqual(['Recipient assignment']);
      change('#emails-exchange', '1');
      expect([...$('#emails-template').options].map(o => o.textContent)).toEqual(['Results summary']);
      await vi.waitFor(() => expect($('#emails-preview').getAttribute('srcdoc')).toBe('<p>u1 ex-1</p>'));
      expect($('#emails-subject').textContent).toBe('Subject results-summary');
    });

    it('says so when nothing can be resent', async () => {
      stubFetch({options: () => json({user: jane, exchanges: []})});
      await openEmails();
      $('[data-email-user-id="u1"]').click();
      await vi.waitFor(() => expect($('#section-emails').textContent).toContain('No emails can be resent to this person.'));
      expect($('#emails-send')).toBeNull();
    });

    it('keeps Send disabled until the preview loads', async () => {
      let finish;
      stubFetch({preview: () => new Promise(resolve => { finish = resolve; })});
      await openEmails();
      $('[data-email-user-id="u1"]').click();
      await vi.waitFor(() => expect(finish).toBeDefined());
      expect($('#emails-send').disabled).toBe(true);
      finish(json({subject: 'S', html: '<p>x</p>'}));
      await previewReady();
    });

    it('keeps Send disabled and shows the error when the preview fails', async () => {
      stubFetch({preview: () => json({error: "That email can't be rebuilt from this exchange"}, 404)});
      await openEmails();
      $('[data-email-user-id="u1"]').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe("That email can't be rebuilt from this exchange"));
      expect($('#emails-send').disabled).toBe(true);
    });

    it('ignores an older preview that arrives late', async () => {
      const pending = {};
      stubFetch({preview: ({params}) => new Promise(resolve => { pending[params.get('exchangeId')] = resolve; })});
      await openEmails();
      $('[data-email-user-id="u1"]').click();
      await vi.waitFor(() => expect(pending['ex-2']).toBeDefined());
      change('#emails-exchange', '1');
      await vi.waitFor(() => expect(pending['ex-1']).toBeDefined());
      pending['ex-1'](json({subject: 'Current', html: '<p>current</p>'}));
      await previewReady();
      pending['ex-2'](json({subject: 'Old', html: '<p>old</p>'}));
      await flush();
      expect($('#emails-subject').textContent).toBe('Current');
      expect($('#emails-preview').getAttribute('srcdoc')).toBe('<p>current</p>');
    });

    it('ignores an older person whose exchanges arrive late', async () => {
      const pending = {};
      stubFetch({options: ({params}) => new Promise(resolve => { pending[params.get('userId')] = resolve; })});
      await openEmails();
      $('[data-email-user-id="u1"]').click();
      $('[data-email-user-id="u2"]').click();
      pending.u2(json({user: {_id: 'u2', name: 'Bob', email: 'bob@x.com'}, exchanges: [newest]}));
      await vi.waitFor(() => expect($('#emails-to')?.value).toBe('bob@x.com'));
      pending.u1(json({user: jane, exchanges: [newest]}));
      await flush();
      expect($('#emails-to').value).toBe('bob@x.com');
    });

    it('escapes names', async () => {
      const name = '<img src=x>';
      stubFetch({
        users: () => json({users: [{...jane, name}]}),
        options: () => json({user: {...jane, name}, exchanges: [{...newest, organizerName: name}]}),
      });
      await selectJane();
      await askToChangeAddress();
      expect($('#section-emails img')).toBeNull();
      expect($('#section-emails').textContent).toContain(name);
    });
  });

  describe('sending', () => {
    it('sends to the saved address without a confirmation', async () => {
      await selectJane();
      $('#emails-send').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe('Email sent to jane@gmial.com'));
      expect(posts()).toEqual([{
        userId: 'u1', exchangeId: 'ex-2', mode: 'secret-santa', template: 'secret-santa', email: 'jane@gmial.com', confirmedMerge: false,
      }]);
    });

    it('treats a case-only change as the same address', async () => {
      await selectJane();
      typeAddress('  JANE@gmial.com ');
      expect($('#emails-send').textContent).toBe('Send');
      $('#emails-send').click();
      await vi.waitFor(() => expect(posts().length).toBe(1));
      expect($('#emails-confirm').hidden).toBe(true);
    });

    it('posts once when Send is double-clicked', async () => {
      await selectJane();
      $('#emails-send').click();
      $('#emails-send').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toContain('Email sent'));
      expect(posts().length).toBe(1);
    });

    it('disables Send when the address is blank', async () => {
      await selectJane();
      typeAddress('  ');
      expect($('#emails-send').disabled).toBe(true);
    });

    it('shows an error and allows another try when the request fails', async () => {
      stubFetch({post: () => { throw new Error('offline'); }});
      await selectJane();
      $('#emails-send').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe('Failed to send email'));
      await previewReady();
    });
  });

  describe('correcting an address', () => {
    it('asks before updating an address', async () => {
      await selectJane();
      typeAddress('jane@gmail.com');
      expect($('#emails-send').textContent).toBe('Update address and send');
      expect($('#section-emails').textContent).toContain("This will update the address on Jane's account.");
      await askToChangeAddress();
      expect($('#emails-confirm').textContent).toContain('Change jane@gmial.com to jane@gmail.com? This account is in 1 exchange.');
      expect(posts()).toEqual([]);

      $('#emails-confirm-yes').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe('Email sent to jane@gmail.com'));
      expect(posts()[0]).toMatchObject({userId: 'u1', email: 'jane@gmail.com', confirmedMerge: false});
      expect($('#emails-confirm').hidden).toBe(true);
      expect($('#emails-send').textContent).toBe('Send');
    });

    it('warns about a merge and sends confirmedMerge', async () => {
      stubFetch();
      const preview = routes.preview;
      routes.preview = ({params}) => params.get('email')
        ? json({subject: 'S', html: 'H', correction: {action: 'merge', exchangeCount: 2, existingName: 'Jane Doe'}})
        : preview({params});
      await selectJane();
      await askToChangeAddress();
      expect($('#emails-confirm').textContent).toContain('This account is in 2 exchanges.');
      expect($('#emails-confirm').textContent).toContain("jane@gmail.com already belongs to Jane Doe. The two accounts will be merged, and this can't be undone.");
      $('#emails-confirm-yes').click();
      await vi.waitFor(() => expect(posts().length).toBe(1));
      expect(posts()[0].confirmedMerge).toBe(true);
    });

    it('cancelling the confirmation sends nothing', async () => {
      await selectJane();
      await askToChangeAddress();
      $('#emails-confirm-no').click();
      expect($('#emails-confirm').hidden).toBe(true);
      await flush();
      expect(posts()).toEqual([]);
      expect($('#emails-send').disabled).toBe(false);
    });

    it('editing the address closes the confirmation', async () => {
      await selectJane();
      await askToChangeAddress();
      typeAddress('someone@else.com');
      expect($('#emails-confirm').hidden).toBe(true);
    });

    it('changing the exchange closes the confirmation', async () => {
      await selectJane();
      await askToChangeAddress();
      change('#emails-exchange', '1');
      expect($('#emails-confirm').hidden).toBe(true);
    });

    it('shows the reason when a correction is refused', async () => {
      stubFetch();
      const preview = routes.preview;
      routes.preview = ({params}) => params.get('email')
        ? json({subject: 'S', html: 'H', correction: {action: 'refuse', exchangeCount: 1, reason: 'Both accounts are in the same exchange.'}})
        : preview({params});
      await selectJane();
      typeAddress('jane@gmail.com');
      $('#emails-send').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe('Both accounts are in the same exchange.'));
      expect($('#emails-confirm').hidden).toBe(true);
      expect(posts()).toEqual([]);
    });

    it("shows Postmark's reason, and retries with the returned userId", async () => {
      let attempts = 0;
      stubFetch({post: ({body}) => ++attempts === 1
        ? json({error: "Invalid 'To' address", userId: 'survivor', email: 'jane@gmail.com', correction: 'merge'}, 502)
        : json({success: true, userId: body.userId, email: body.email, correction: 'none'})});
      await selectJane();
      await askToChangeAddress();
      $('#emails-confirm-yes').click();
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe("Invalid 'To' address"));
      await previewReady();
      expect($('#emails-send').textContent).toBe('Send');

      $('#emails-send').click();
      await vi.waitFor(() => expect(posts().length).toBe(2));
      expect(posts()[1]).toMatchObject({userId: 'survivor', email: 'jane@gmail.com', confirmedMerge: false});
    });

    it('refreshes the search results after a correction', async () => {
      stubFetch({post: ({body}) => json({success: true, userId: 'u1', email: body.email, correction: 'update'})});
      await selectJane();
      const searches = () => fetch.mock.calls.filter(([url]) => url.includes('api-admin-users-get')).length;
      expect(searches()).toBe(1);
      await askToChangeAddress();
      $('#emails-confirm-yes').click();
      await vi.waitFor(() => expect(searches()).toBe(2));
    });

    it("does not let a finished send change another person's form", async () => {
      let finish;
      const bob = {_id: 'u2', name: 'Bob', email: 'bob@x.com'};
      stubFetch({
        options: ({params}) => json({user: params.get('userId') === 'u2' ? bob : jane, exchanges: [newest]}),
        post: () => new Promise(resolve => { finish = resolve; }),
      });
      await selectJane();
      $('#emails-send').click();
      await vi.waitFor(() => expect(finish).toBeDefined());
      $('[data-email-user-id="u2"]').click();
      await vi.waitFor(() => expect($('#emails-to').value).toBe('bob@x.com'));
      await previewReady();
      finish(json({success: true, userId: 'u1', email: 'jane@gmial.com', correction: 'none'}));
      await vi.waitFor(() => expect($('#snackbar').textContent).toBe('Email sent to jane@gmial.com'));
      expect($('#emails-to').value).toBe('bob@x.com');
      $('#emails-send').click();
      await vi.waitFor(() => expect(posts().length).toBe(2));
      expect(posts()[1].userId).toBe('u2');
    });
  });
});
