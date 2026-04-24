/**
 * live-grid.js — Excel-like editable data grid with auto-save via PATCH API
 *
 * Usage:
 *   LiveGrid.render(container, { entityId, period, table, columns, rows })
 *
 *   columns: [{ key, label, type: 'text'|'number', readOnly }]
 *   rows:    array of objects (from the SQLite API)
 */

const LiveGrid = (() => {

    // Debounce helper
    function debounce(fn, ms) {
        let t;
        return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
    }

    // Format number for display
    function fmtNum(v) {
        if (v === '' || v === null || v === undefined) return '';
        const n = parseFloat(v);
        return isNaN(n) ? v : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /**
     * Render a live-editable grid inside `container`.
     * @param {HTMLElement} container
     * @param {object} opts
     *   opts.entityId  {string}
     *   opts.period    {string}  MMYYYY
     *   opts.table     {string}  gstr2b | purchase_register | gstr3b | tags
     *   opts.columns   {Array}   [{ key, label, type, readOnly }]
     *   opts.rows      {Array}   row objects from server
     *   opts.caption   {string}  optional table caption
     */
    function render(container, opts) {
        const { entityId, period, table, columns, rows, caption } = opts;

        if (!rows || rows.length === 0) {
            container.innerHTML = `<div class="empty-state"><p>No data available.</p></div>`;
            return;
        }

        // Status indicator element (reused across saves)
        let statusEl;

        const tableEl = document.createElement('div');
        tableEl.className = 'live-grid-wrapper';
        tableEl.innerHTML = `
            <div class="live-grid-header">
                ${caption ? `<span class="live-grid-caption">${caption}</span>` : ''}
                <span class="live-grid-status" id="lg-status-${table}"></span>
            </div>
            <div class="live-grid-scroll">
                <table class="live-grid-table">
                    <thead>
                        <tr>
                            ${columns.map(c => `<th>${c.label}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map((row, ri) => `
                        <tr data-rowid="${row.id || ri}">
                            ${columns.map(col => {
                                const val = row[col.key] ?? '';
                                if (col.readOnly) {
                                    return `<td class="lg-readonly">${col.type === 'number' ? fmtNum(val) : escHtml(val)}</td>`;
                                }
                                return `<td contenteditable="true"
                                    data-col="${col.key}"
                                    data-type="${col.type || 'text'}"
                                    data-orig="${escAttr(String(val))}"
                                    class="lg-cell">${col.type === 'number' ? fmtNum(val) : escHtml(val)}</td>`;
                            }).join('')}
                        </tr>`).join('')}
                    </tbody>
                </table>
            </div>`;

        container.appendChild(tableEl);
        statusEl = tableEl.querySelector(`#lg-status-${table}`);

        // Attach debounced save handler to each editable cell
        const saveCell = debounce(async (cell, rowId) => {
            const col     = cell.dataset.col;
            const rawText = cell.textContent.trim();
            const orig    = cell.dataset.orig;

            // Parse number fields
            let value = rawText;
            if (cell.dataset.type === 'number') {
                value = parseFloat(rawText.replace(/,/g, '')) || 0;
            }

            if (String(value) === orig) return; // no change

            setStatus('saving');
            try {
                await fetch(`/api/data/${entityId}/${period}/${table}/${rowId}`, {
                    method:  'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify({ [col]: value }),
                });
                cell.dataset.orig = String(value);
                cell.classList.remove('lg-dirty');
                setStatus('saved');
            } catch (err) {
                cell.classList.add('lg-error');
                setStatus('error', err.message);
            }
        }, 600);

        tableEl.querySelectorAll('.lg-cell').forEach(cell => {
            cell.addEventListener('input', () => {
                cell.classList.add('lg-dirty');
                const rowId = cell.closest('tr').dataset.rowid;
                saveCell(cell, rowId);
            });

            // On focus select all text for easy replacement
            cell.addEventListener('focus', () => {
                const range = document.createRange();
                range.selectNodeContents(cell);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            });

            // Prevent newlines on Enter; move to next cell instead
            cell.addEventListener('keydown', e => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    const allCells = [...tableEl.querySelectorAll('.lg-cell')];
                    const idx = allCells.indexOf(cell);
                    if (allCells[idx + 1]) allCells[idx + 1].focus();
                }
                if (e.key === 'Tab') {
                    // Let default tab behavior work
                }
            });
        });

        let statusTimer;
        function setStatus(state, msg) {
            clearTimeout(statusTimer);
            if (state === 'saving') {
                statusEl.textContent  = 'Saving…';
                statusEl.className    = 'live-grid-status saving';
            } else if (state === 'saved') {
                statusEl.textContent  = 'Saved ✓';
                statusEl.className    = 'live-grid-status saved';
                statusTimer = setTimeout(() => { statusEl.textContent = ''; statusEl.className = 'live-grid-status'; }, 2000);
            } else if (state === 'error') {
                statusEl.textContent  = `Save failed: ${msg || 'unknown error'}`;
                statusEl.className    = 'live-grid-status error';
            }
        }
    }

    function escHtml(str) {
        const d = document.createElement('div');
        d.textContent = String(str ?? '');
        return d.innerHTML;
    }

    function escAttr(str) {
        return String(str ?? '').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    return { render };
})();
