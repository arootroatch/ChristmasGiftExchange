import fs from 'node:fs';
import path from 'node:path';
import {getDb} from '../shared/db.mjs';

const emailsDir = path.resolve(process.cwd(), 'netlify', 'shared', 'emails');

function listTemplates() {
    return fs.readdirSync(emailsDir)
        .filter(f => f.endsWith('.mjs') && f !== 'layout.mjs' && f !== 'escapeHtml.mjs')
        .map(f => f.replace('.mjs', ''));
}

function humanize(camelCase) {
    return camelCase
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, s => s.toUpperCase())
        .trim();
}

const loadTemplate = name => import(`../shared/emails/${name}.mjs`);

// A template exporting `variants` ([{id, label}]) gets one preview entry per variant.
async function listPreviews() {
    const entries = await Promise.all(listTemplates().map(async template => {
        const {variants} = await loadTemplate(template);
        if (!variants) return [{template, label: humanize(template)}];
        return variants.map(v => ({template, variant: v.id, label: `${humanize(template)}: ${v.label}`}));
    }));
    return entries.flat();
}

const badRequest = error => ({statusCode: 400, body: JSON.stringify({error})});

export async function handler(event) {
    if (process.env.CONTEXT !== 'dev') {
        return {statusCode: 404, body: 'Not Found'};
    }
    if (event.httpMethod !== 'GET') {
        return {statusCode: 405, body: 'Method Not Allowed'};
    }

    const {template: templateName, variant} = event.queryStringParameters ?? {};

    if (!templateName) {
        return {
            statusCode: 200,
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify(await listPreviews()),
        };
    }

    if (!listTemplates().includes(templateName)) {
        return badRequest(`Unknown template: ${templateName}`);
    }

    const module = await loadTemplate(templateName);
    if (variant && !module.variants?.some(v => v.id === variant)) {
        return badRequest(`Unknown variant: ${variant}`);
    }

    try {
        const db = await getDb();
        const data = await module.getData(db, variant);
        const html = module.render(data);

        return {
            statusCode: 200,
            headers: {'Content-Type': 'text/html'},
            body: html,
        };
    } catch (error) {
        return {
            statusCode: 500,
            headers: {'Content-Type': 'text/html'},
            body: `<html><body><h1>Preview Error</h1><p>No seed data found. Run <code>bin/db</code> first.</p><pre>${error.message}</pre></body></html>`,
        };
    }
}
