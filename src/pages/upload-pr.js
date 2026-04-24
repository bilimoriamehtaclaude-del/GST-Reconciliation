/**
 * upload-pr.js — Purchase Register (Books) Upload Page
 * Features: Column mapping UI with save/reuse templates, preview, import
 */

const UploadPRPage = (() => {
    let rawRows = [];
    let headers = [];
    let currentMapping = {};
    let selectedFile = null;

    const SYSTEM_FIELDS = [
        { key: 'supplierGstin',  label: 'Supplier GSTIN *',        required: true },
        { key: 'supplierName',   label: 'Supplier Name',           required: false },
        { key: 'invoiceNo',      label: 'Invoice No *',            required: true },
        { key: 'invoiceDate',    label: 'Invoice Date',            required: false },
        { key: 'period',         label: 'Period (MM/YYYY)',         required: false },
        { key: 'taxableValue',   label: 'Taxable Value',           required: false },
        { key: 'cgst',           label: 'CGST',                    required: false },
        { key: 'sgst',           label: 'SGST',                    required: false },
        { key: 'igst',           label: 'IGST',                    required: false },
        { key: 'cess',           label: 'CESS',                    required: false },
        { key: 'invoiceValue',   label: 'Invoice Value',           required: false },
    ];

    async function render(container, companyId) {
        if (!companyId) {
            container.innerHTML = noCompanyMsg(); return;
        }

        rawRows = []; headers = []; currentMapping = {}; selectedFile = null;

        const existing = await GSTDb.pr.getByCompany(companyId);
        const byPeriod = {};
        for (const r of existing) byPeriod[r.period] = (byPeriod[r.period] || 0) + 1;
        const periods = Object.entries(byPeriod).sort((a, b) => b[0].localeCompare(a[0]));

        const savedMappings = await GSTDb.mappings.getByCompany(companyId);

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Upload Books (Purchase Register)</div>
                <div class="section-subtitle">Upload your purchase register in Excel or CSV format</div>
            </div>
        </div>

        ${periods.length > 0 ? `
        <div class="card mb-3">
            <div class="card-header"><div class="card-title">Uploaded Periods</div></div>
            <div class="table-container">
                <table>
                    <thead><tr><th>Period</th><th>Records</th><th>Actions</th></tr></thead>
                    <tbody>${periods.map(([p, count]) => `<tr>
                        <td>${Fmt.displayPeriod(p)}</td><td>${count}</td>
                        <td><button class="btn btn-danger btn-sm" onclick="UploadPRPage.deletePeriod('${companyId}','${p}')">Delete</button></td>
                    </tr>`).join('')}</tbody>
                </table>
            </div>
        </div>` : ''}

        <div class="steps mb-3">
            <div class="step active" id="pr-step-ind-1"><div class="step-num">1</div><span>Upload File</span></div>
            <div class="step-line"></div>
            <div class="step" id="pr-step-ind-2"><div class="step-num">2</div><span>Map Columns</span></div>
            <div class="step-line"></div>
            <div class="step" id="pr-step-ind-3"><div class="step-num">3</div><span>Preview & Import</span></div>
        </div>

        <!-- Step 1: Upload -->
        <div id="pr-step-1" class="card">
            <div class="drop-zone" id="dz-pr">
                <input type="file" id="fi-pr" accept=".xlsx,.xls,.csv" style="display:none">
                <div class="drop-zone-icon">
                    <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M9 12l8-8h22a4 4 0 014 4v36a4 4 0 01-4 4H13a4 4 0 01-4-4V12zM9 12h12V4"/>
                        <path d="M20 28l4 4 8-8"/>
                    </svg>
                </div>
                <div class="drop-zone-text">Drop Purchase Register file here</div>
                <div class="drop-zone-hint">Excel (.xlsx / .xls) • CSV</div>
                ${savedMappings.length > 0 ? `
                <div class="mt-2" style="font-size: 0.85rem; color: var(--text-secondary);">
                    Saved templates: ${savedMappings.map(m => `<strong>${Fmt.escHtml(m.name)}</strong>`).join(', ')}
                </div>` : ''}
                <button class="btn btn-secondary mt-2" onclick="document.getElementById('fi-pr').click()">Browse File</button>
            </div>
            <div id="file-info-pr" class="file-info hidden"></div>
        </div>

        <!-- Step 2: Column Mapping (hidden) -->
        <div id="pr-step-2" class="card hidden mt-2">
            <div class="card-header">
                <div class="card-title">Map Columns</div>
                <div class="card-subtitle">Match your file's columns to the required fields</div>
                <div class="flex gap-sm">
                    ${savedMappings.length > 0 ? `
                    <select class="form-select" id="load-template" style="width: auto;" onchange="UploadPRPage.loadTemplate(this.value, '${companyId}')">
                        <option value="">Load saved template...</option>
                        ${savedMappings.map(m => `<option value="${m.id}">${Fmt.escHtml(m.name)}</option>`).join('')}
                    </select>` : ''}
                    <button class="btn btn-secondary btn-sm" id="btn-save-template">Save Template</button>
                </div>
            </div>
            <div id="mapping-ui" class="mapping-grid"></div>
            <div class="flex gap-sm mt-3">
                <button class="btn btn-secondary" onclick="UploadPRPage.resetPR()">Start Over</button>
                <button class="btn btn-primary" id="btn-preview-pr">Preview Mapped Data</button>
            </div>
        </div>

        <!-- Step 3: Preview & Import (hidden) -->
        <div id="pr-step-3" class="card hidden mt-2">
            <div class="card-header"><div class="card-title">Period Detection & Preview</div></div>
            <div id="period-summary-pr" class="mb-3"></div>
            <div id="preview-pr" class="preview-wrapper"></div>
            <div class="flex gap-sm mt-3">
                <button class="btn btn-secondary" onclick="UploadPRPage.backToMapping()">Back to Mapping</button>
                <button class="btn btn-primary" id="btn-import-pr">Import Records</button>
            </div>
        </div>`;

        setupDragDrop(companyId, savedMappings);
    }

    function setupDragDrop(companyId, savedMappings) {
        const dz = document.getElementById('dz-pr');
        const fi = document.getElementById('fi-pr');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => { if (fi.files[0]) handleFile(fi.files[0], companyId, savedMappings); });
        dz.addEventListener('click', (e) => { if (e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') fi.click(); });
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', (e) => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0], companyId, savedMappings);
        });
    }

    async function handleFile(file, companyId, savedMappings) {
        selectedFile = file;
        const info = document.getElementById('file-info-pr');
        if (info) { info.textContent = `${file.name} • ${(file.size / 1024).toFixed(1)} KB`; info.classList.remove('hidden'); }

        try {
            const result = await ExcelUtil.readFile(file);
            rawRows = result.rows;
            headers = result.headers;

            // Auto-detect mapping
            currentMapping = autoDetect(headers);

            renderMappingUI(headers, currentMapping);

            document.getElementById('pr-step-2')?.classList.remove('hidden');
            setPRStep(2);

            document.getElementById('btn-preview-pr')?.addEventListener('click', () => showPreview(companyId));
            document.getElementById('btn-save-template')?.addEventListener('click', () => saveTemplate(companyId));

        } catch (err) {
            App.toast(`Error reading file: ${err.message}`, 'error');
        }
    }

    function autoDetect(hdrs) {
        const map = {};
        const patterns = {
            period:         [/^period$/i, /return.*period/i, /month.*year/i, /voucher.*month/i, /^month$/i],
            supplierGstin:  [/gstin/i, /gst\s*no/i, /ctin/i, /vendor.*gstin/i, /party.*gstin/i],
            supplierName:   [/supplier.*name/i, /vendor.*name/i, /party.*name/i, /trade.*name/i],
            invoiceNo:      [/invoice.*no/i, /inv.*no/i, /bill.*no/i, /document.*no/i, /voucher.*no/i],
            invoiceDate:    [/invoice.*date/i, /inv.*date/i, /bill.*date/i, /^date$/i, /voucher.*date/i],
            taxableValue:   [/taxable.*val/i, /taxable.*amt/i, /taxable/i, /txval/i],
            igst:           [/^igst$/i, /integrated/i],
            cgst:           [/^cgst$/i, /central/i],
            sgst:           [/^sgst$/i, /state/i, /utgst/i],
            cess:           [/^cess$/i],
            invoiceValue:   [/invoice.*val/i, /total.*val/i, /^amount$/i, /^total$/i],
        };
        for (const [field, regexList] of Object.entries(patterns)) {
            for (const re of regexList) {
                const found = hdrs.find(h => re.test(h));
                if (found) { map[field] = found; break; }
            }
        }
        return map;
    }

    function renderMappingUI(hdrs, mapping) {
        const container = document.getElementById('mapping-ui');
        if (!container) return;
        const options = ['', ...hdrs].map(h => `<option value="${Fmt.escHtml(h)}">${h || '— Not Mapped —'}</option>`).join('');

        container.innerHTML = SYSTEM_FIELDS.map(f => `
        <div class="mapping-row">
            <div class="mapping-label">${f.label}</div>
            <div class="mapping-select">
                <select class="form-select" id="map-${f.key}" data-field="${f.key}"
                    onchange="UploadPRPage.onMappingChange('${f.key}', this.value)">
                    ${['', ...hdrs].map(h => `<option value="${Fmt.escHtml(h)}" ${mapping[f.key] === h ? 'selected' : ''}>${h || '— Not Mapped —'}</option>`).join('')}
                </select>
            </div>
            ${mapping[f.key] ? `<span class="badge-matched">✓</span>` : f.required ? `<span class="badge-warn">Required</span>` : ''}
        </div>`).join('');
    }

    function onMappingChange(field, value) {
        currentMapping[field] = value || undefined;
        if (!value) delete currentMapping[field];
    }

    async function loadTemplate(templateId, companyId) {
        if (!templateId) return;
        const savedMappings = await GSTDb.mappings.getByCompany(companyId);
        const tmpl = savedMappings.find(m => m.id === templateId);
        if (!tmpl) return;
        currentMapping = { ...tmpl.mapping };
        renderMappingUI(headers, currentMapping);
        App.toast(`Template "${tmpl.name}" loaded`, 'success');
    }

    async function saveTemplate(companyId) {
        const name = prompt('Template name:', 'My Mapping');
        if (!name) return;
        await GSTDb.mappings.save(companyId, { name, mapping: currentMapping });
        App.toast(`Template "${name}" saved`, 'success');
    }

    function showPreview(companyId) {
        const missing = SYSTEM_FIELDS.filter(f => f.required && !currentMapping[f.key]);
        if (missing.length > 0) {
            App.toast(`Please map required fields: ${missing.map(f => f.label).join(', ')}`, 'error');
            return;
        }

        const mapped = ExcelUtil.applyMapping(rawRows, currentMapping);
        if (mapped.length === 0) { App.toast('No valid records found after mapping. Check GSTIN column.', 'warning'); return; }

        // Detect/normalise period on each record
        for (const r of mapped) {
            r.period = detectPeriod(r.period, r.invoiceDate);
        }

        const preview = document.getElementById('preview-pr');
        if (preview) {
            preview.innerHTML = `
            <div class="table-container">
                <table>
                    <thead><tr>
                        <th>GSTIN</th><th>Supplier</th><th>Invoice No</th><th>Date</th><th>Period</th>
                        <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                    </tr></thead>
                    <tbody>
                        ${mapped.slice(0, 10).map(r => `<tr>
                            <td class="mono">${Fmt.escHtml(String(r.supplierGstin || ''))}</td>
                            <td>${Fmt.escHtml(Fmt.truncate(String(r.supplierName || ''), 18))}</td>
                            <td>${Fmt.escHtml(String(r.invoiceNo || ''))}</td>
                            <td>${r.invoiceDate || '—'}</td>
                            <td>${r.period ? Fmt.displayPeriod(r.period) : '<span style="color:var(--warning)">?</span>'}</td>
                            <td class="num">${Fmt.currency(parseFloat(r.cgst) || 0)}</td>
                            <td class="num">${Fmt.currency(parseFloat(r.sgst) || 0)}</td>
                            <td class="num">${Fmt.currency(parseFloat(r.igst) || 0)}</td>
                        </tr>`).join('')}
                    </tbody>
                </table>
                ${mapped.length > 10 ? `<p class="preview-note">Showing first 10 of ${mapped.length} records</p>` : ''}
            </div>`;
        }

        renderPeriodSummaryPR(mapped);
        document.getElementById('pr-step-3')?.classList.remove('hidden');
        setPRStep(3);

        const importBtn = document.getElementById('btn-import-pr');
        if (importBtn) {
            const fresh = importBtn.cloneNode(true);
            importBtn.parentNode.replaceChild(fresh, importBtn);
            fresh.addEventListener('click', () => doImport(companyId, mapped));
        }
    }

    function renderPeriodSummaryPR(records) {
        const el = document.getElementById('period-summary-pr');
        if (!el) return;

        const groups = {};
        let undetected = 0;
        for (const r of records) {
            if (r.period) groups[r.period] = (groups[r.period] || 0) + 1;
            else undetected++;
        }
        const periods = Object.keys(groups).sort();

        let html = `<div style="background:var(--surface-alt,#1e2235);border:1px solid var(--border);border-radius:8px;padding:16px">`;
        html += `<div style="font-weight:600;margin-bottom:10px;font-size:0.9rem">Periods Detected in File</div>`;

        if (periods.length > 0) {
            html += `<table style="width:100%;border-collapse:collapse;font-size:0.85rem">
                <thead><tr>
                    <th style="text-align:left;padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted)">Period</th>
                    <th style="text-align:right;padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted)">Records</th>
                    <th style="text-align:left;padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted)">Action</th>
                </tr></thead><tbody>`;
            for (const p of periods) {
                html += `<tr>
                    <td style="padding:6px 10px">${Fmt.displayPeriod(p)}</td>
                    <td style="padding:6px 10px;text-align:right">${groups[p].toLocaleString()}</td>
                    <td style="padding:6px 10px;color:var(--success,#22c55e)">✓ Will import</td>
                </tr>`;
            }
            html += `</tbody></table>`;
        }

        if (undetected > 0) {
            html += `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">
                <div style="color:var(--warning,#f59e0b);font-size:0.83rem;margin-bottom:8px">
                    ⚠ ${undetected} record(s) have no period detected.
                    Map the <strong>Period</strong> column, or set a fallback below.
                </div>
                <div class="form-group" style="max-width:220px">
                    <label class="form-label">Fallback Period</label>
                    <select class="form-select" id="period-fallback-pr">
                        <option value="">— Skip undetected —</option>
                        ${Fmt.getReturnPeriods().map(p => `<option value="${p.value}">${p.label}</option>`).join('')}
                    </select>
                </div>
            </div>`;
        }

        if (periods.length === 0 && !undetected) {
            html += `<p style="color:var(--text-muted);font-size:0.85rem">No records found.</p>`;
        }

        html += `</div>`;
        el.innerHTML = html;
    }

    async function doImport(companyId, mapped) {
        const btn = document.getElementById('btn-import-pr');
        if (btn) { btn.disabled = true; btn.textContent = 'Importing...'; }

        try {
            const fallbackPeriod = document.getElementById('period-fallback-pr')?.value || '';
            const groups = {};
            for (const r of mapped) {
                const p = r.period || fallbackPeriod;
                if (!p) continue;
                if (!groups[p]) groups[p] = [];
                groups[p].push(r);
            }

            const periods = Object.keys(groups);
            if (periods.length === 0) {
                App.toast('Cannot determine period. Please set a fallback period.', 'error');
                if (btn) { btn.disabled = false; btn.textContent = 'Import Records'; }
                return;
            }

            let totalImported = 0;
            for (const period of periods) {
                await GSTDb.pr.deleteByPeriod(companyId, period);
                const count = await GSTDb.pr.addRecords(companyId, period, groups[period]);
                totalImported += count;
            }

            await App.refreshPeriods();
            const periodLabels = periods.map(Fmt.displayPeriod).join(', ');
            App.toast(`Imported ${totalImported} records across ${periods.length} period(s): ${periodLabels}`, 'success');
            render(document.getElementById('page-content'), companyId);
        } catch (err) {
            App.toast(`Import failed: ${err.message}`, 'error');
            if (btn) { btn.disabled = false; btn.textContent = 'Import Records'; }
        }
    }

    // Period detection (same logic as upload-2b.js)
    const MONTH_NAME_MAP = {
        jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',
        jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12',
    };

    function detectPeriod(rawPeriod, invoiceDate) {
        if (rawPeriod) {
            const p = normalisePeriodString(String(rawPeriod).trim());
            if (p) return p;
        }
        if (invoiceDate) {
            const d = parseAnyDate(String(invoiceDate));
            if (d) return String(d.getMonth() + 1).padStart(2, '0') + d.getFullYear();
        }
        return '';
    }

    function normalisePeriodString(s) {
        if (/^\d{6}$/.test(s)) return s;
        let m = s.match(/^(\d{1,2})[\/\-](\d{4})$/);
        if (m) return m[1].padStart(2, '0') + m[2];
        m = s.match(/^(\d{4})[\/\-](\d{1,2})$/);
        if (m) return m[2].padStart(2, '0') + m[1];
        m = s.match(/^([A-Za-z]+)[\s\-\/](\d{4})$/);
        if (m) { const mon = MONTH_NAME_MAP[m[1].toLowerCase().slice(0,3)]; if (mon) return mon + m[2]; }
        return '';
    }

    function parseAnyDate(s) {
        if (!s) return null;
        let m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
        if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
        m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
        const d = new Date(s); return isNaN(d) ? null : d;
    }

    async function removeExistingFile(companyId, period, fileType) {
        const existing = await GSTDb.uploadedFiles.getByPeriod(companyId, period);
        for (const f of existing.filter(f => f.fileType === fileType)) {
            await Api.deleteFile(f.serverFileName).catch(() => {});
            await GSTDb.uploadedFiles.remove(f.id);
        }
    }

    async function deletePeriod(companyId, period) {
        if (!confirm(`Delete Books data for ${Fmt.displayPeriod(period)}?`)) return;
        await GSTDb.pr.deleteByPeriod(companyId, period);
        await App.refreshPeriods();
        App.toast(`Deleted Books data for ${Fmt.displayPeriod(period)}`, 'info');
        render(document.getElementById('page-content'), companyId);
    }

    function backToMapping() {
        document.getElementById('pr-step-3')?.classList.add('hidden');
        setPRStep(2);
    }

    function resetPR() {
        rawRows = []; headers = []; currentMapping = {}; selectedFile = null;
        document.getElementById('pr-step-2')?.classList.add('hidden');
        document.getElementById('pr-step-3')?.classList.add('hidden');
        document.getElementById('file-info-pr')?.classList.add('hidden');
        setPRStep(1);
    }

    function setPRStep(n) {
        [1, 2, 3].forEach(i => document.getElementById(`pr-step-ind-${i}`)?.classList.toggle('active', i <= n));
    }

    function noCompanyMsg() {
        return `<div class="empty-state"><div class="empty-state-title">No Company Selected</div>
            <div class="empty-state-text">Please select or create a company first.</div>
            <button class="btn btn-primary" onclick="App.navigate('companies')">Manage Companies</button></div>`;
    }

    return { render, deletePeriod, backToMapping, resetPR, onMappingChange, loadTemplate };
})();
