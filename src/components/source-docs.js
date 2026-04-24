/**
 * source-docs.js — Source Documents Widget
 *
 * Renders a "Source Documents" card for a given company + period,
 * listing uploaded files with Download and Delete/Replace actions.
 */

const SourceDocs = (() => {

    const FILE_TYPE_LABELS = {
        gstr2b: 'GSTR 2B',
        pr:     'Purchase Register (Books)',
        gstr3b: 'GSTR 3B',
    };

    const FILE_TYPE_ICONS = {
        gstr2b: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 12v1a1 1 0 001 1h8a1 1 0 001-1v-1M8 2v9M5 7l3 3 3-3"/></svg>`,
        pr:     `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2h5l4 4v8a1 1 0 01-1 1H4a1 1 0 01-1-1V3a1 1 0 011-1z"/><path d="M9 2v4h4"/></svg>`,
        gstr3b: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="12" height="12" rx="2"/><path d="M5 8h6M8 5v6"/></svg>`,
    };

    /**
     * Render the source docs card into a container element.
     * @param {HTMLElement} container
     * @param {string}      companyId
     * @param {string}      period     — must be a specific period (not empty)
     */
    async function render(container, companyId, period) {
        if (!container) return;
        if (!companyId || !period) { container.innerHTML = ''; return; }

        const files = await GSTDb.uploadedFiles.getByPeriod(companyId, period);

        // Sort by file type order
        const order = ['gstr2b', 'pr', 'gstr3b'];
        files.sort((a, b) => order.indexOf(a.fileType) - order.indexOf(b.fileType));

        container.innerHTML = `
        <div class="card source-docs-card mb-3">
            <div class="card-header">
                <div>
                    <div class="card-title">
                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="margin-right:6px;vertical-align:-2px">
                            <path d="M4 2h5l4 4v8a1 1 0 01-1 1H4a1 1 0 01-1-1V3a1 1 0 011-1z"/><path d="M9 2v4h4"/>
                        </svg>
                        Source Documents
                    </div>
                    <div class="card-subtitle">Uploaded files for ${Fmt.displayPeriod(period)}</div>
                </div>
            </div>

            ${files.length === 0 ? `
            <p class="source-docs-empty">No files uploaded for this period. Upload 2B and PR files to see them here.</p>
            ` : `
            <div class="source-docs-list">
                ${files.map(f => renderFileRow(f, companyId, period)).join('')}
            </div>`}
        </div>`;
    }

    function renderFileRow(f, companyId, period) {
        const icon    = FILE_TYPE_ICONS[f.fileType] || FILE_TYPE_ICONS.pr;
        const label   = FILE_TYPE_LABELS[f.fileType] || f.fileType;
        const size    = f.size ? formatSize(f.size) : '';
        const dateStr = new Date(f.uploadedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

        return `
        <div class="source-doc-row" id="sdoc-${f.id}">
            <div class="sdoc-icon">${icon}</div>
            <div class="sdoc-info">
                <div class="sdoc-label">${label}</div>
                <div class="sdoc-name" title="${Fmt.escHtml(f.originalName)}">${Fmt.escHtml(f.originalName)}</div>
                <div class="sdoc-meta">${dateStr}${size ? ' &bull; ' + size : ''}</div>
            </div>
            <div class="sdoc-actions">
                <button class="btn btn-secondary btn-sm" onclick="SourceDocs.download('${f.serverFileName}', '${Fmt.escHtml(f.originalName)}')" title="Download original file">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M2 10v2a1 1 0 001 1h8a1 1 0 001-1v-2M7 2v7M4 6l3 3 3-3"/>
                    </svg>
                    Download
                </button>
                <button class="btn btn-danger btn-sm" onclick="SourceDocs.deleteFile('${f.id}', '${f.serverFileName}', '${companyId}', '${period}')" title="Delete this file">
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M2 3h10M5 3V2h4v1M6 6v4M8 6v4M3 3l1 8h6l1-8"/>
                    </svg>
                    Delete
                </button>
            </div>
        </div>`;
    }

    function download(serverFileName, originalName) {
        Api.downloadFile(serverFileName, originalName);
    }

    async function deleteFile(fileId, serverFileName, companyId, period) {
        if (!confirm(`Delete "${serverFileName.split('_').pop()}" from server?\n\nThis only removes the stored file — reconciliation data is kept.`)) return;
        try {
            await Api.deleteFile(serverFileName);
        } catch (e) {
            console.warn('Server delete failed (file may already be gone):', e.message);
        }
        await GSTDb.uploadedFiles.remove(fileId);
        App.toast('File deleted', 'info');

        // Re-render widget
        const container = document.getElementById('source-docs-container');
        if (container) await render(container, companyId, period);
    }

    function formatSize(bytes) {
        if (bytes < 1024)       return bytes + ' B';
        if (bytes < 1048576)    return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / 1048576).toFixed(1) + ' MB';
    }

    return { render, download, deleteFile };
})();
