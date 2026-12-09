// Each entry: {template, variant?, label} from api-email-preview-get.
async function fetchPreviewList() {
    const response = await fetch('/.netlify/functions/api-email-preview-get');
    return response.json();
}

async function fetchRenderedEmail({template, variant}) {
    const params = new URLSearchParams({template, ...(variant && {variant})});
    const response = await fetch(`/.netlify/functions/api-email-preview-get?${params}`);
    return response.text();
}

const keyOf = ({template, variant}) => variant ? `${template}:${variant}` : template;

function renderSidebar(entries, onSelect) {
    const list = document.getElementById('template-list');
    entries.forEach(entry => {
        const button = document.createElement('button');
        button.className = 'template-link';
        button.textContent = entry.label;
        button.dataset.template = keyOf(entry);
        button.addEventListener('click', () => onSelect(entry));
        list.appendChild(button);
    });
}

function setActive(entry) {
    document.querySelectorAll('.template-link').forEach(el => {
        el.classList.toggle('active', el.dataset.template === keyOf(entry));
    });
}

async function loadPreview(entry) {
    setActive(entry);
    const html = await fetchRenderedEmail(entry);
    document.getElementById('preview-frame').srcdoc = html;
}

export async function main() {
    const entries = await fetchPreviewList();
    renderSidebar(entries, loadPreview);
    if (entries.length > 0) {
        await loadPreview(entries[0]);
    }
}
