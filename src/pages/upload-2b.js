/**
 * upload-2b.js — GSTR 2B Upload Page
 *
 * Flows:
 *   JSON (GST Portal)       → auto-parse → period & preview → import
 *   Single-sheet Excel/CSV  → column mapping → period & preview → import
 *   Multi-sheet Excel       → sheet selector → per-sheet mapping tabs → period & preview → import
 */

const Upload2BPage = (() => {
    // State
    let allSheets      = [];   // [{ sheetName, headers, rows }] — all sheets in workbook
    let selectedSheets = [];   // sheet names the user picked
    let sheetMappings  = {};   // { sheetName: { supplierGstin: col, ... } }
    let activeTab      = '';   // currently shown mapping tab
    let parsedData     = null; // final merged records for step 3
    let selectedFile   = null;
    let fileFormat     = '';   // 'json' | 'excel'

    // Known B2B-type GST sheet name patterns (auto-select)
    const AUTO_SELECT_SHEETS = [/^b2b$/i, /^b2ba$/i, /^cdnr$/i, /^cdnra$/i, /^impg$/i, /^impgsez$/i];

    const SYSTEM_FIELDS = [
        { key: 'supplierGstin', label: 'Supplier GSTIN *', required: true  },
        { key: 'supplierName',  label: 'Supplier Name',    required: false },
        { key: 'invoiceNo',     label: 'Invoice No *',     required: true  },
        { key: 'invoiceDate',   label: 'Invoice Date',     required: false },
        { key: 'returnPeriod',  label: 'Return Period (MM/YYYY)', required: false },
        { key: 'invoiceType',   label: 'Invoice Type',     required: false },
        { key: 'taxableValue',  label: 'Taxable Value',    required: false },
        { key: 'cgst',          label: 'CGST',             required: false },
        { key: 'sgst',          label: 'SGST',             required: false },
        { key: 'igst',          label: 'IGST',             required: false },
        { key: 'cess',          label: 'CESS',             required: false },
        { key: 'invoiceValue',  label: 'Invoice Value',    required: false },
        { key: 'itcAvailable',  label: 'ITC Available',    required: false },
    ];

    // ── Render ─────────────────────────────────────────────────────────────

    async function render(container, companyId) {
        if (!companyId) { container.innerHTML = noCompanyMsg(); return; }

        // reset state
        allSheets = []; selectedSheets = []; sheetMappings = {}; activeTab = '';
        parsedData = null; selectedFile = null; fileFormat = '';

        const existing = await GSTDb.gstr2b.getByCompany(companyId);
        const byPeriod = {};
        for (const r of existing) byPeriod[r.returnPeriod] = (byPeriod[r.returnPeriod] || 0) + 1;
        const periods = Object.entries(byPeriod).sort((a, b) => b[0].localeCompare(a[0]));

        const savedMappings = await GSTDb.mappings.getByCompany(companyId);

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Upload GSTR 2B</div>
                <div class="section-subtitle">JSON (GST Portal) auto-parses. Excel/CSV shows column mapping per sheet.</div>
            </div>
        </div>

        ${periods.length > 0 ? `
        <div class="card mb-3">
            <div class="card-header"><div class="card-title">Uploaded Periods</div></div>
            <div class="table-container">
                <table>
                    <thead><tr><th>Period</th><th>Records</th><th>Actions</th></tr></thead>
                    <tbody>${periods.map(([p, count]) => `<tr>
                        <td>${Fmt.displayPeriod(p)}</td>
                        <td>${count.toLocaleString()}</td>
                        <td><button class="btn btn-danger btn-sm" onclick="Upload2BPage.deletePeriod('${companyId}','${p}')">Delete</button></td>
                    </tr>`).join('')}</tbody>
                </table>
            </div>
        </div>` : ''}

        <!-- Step indicators -->
        <div class="steps mb-3">
            <div class="step active" id="step-ind-1"><div class="step-num">1</div><span>Upload File</span></div>
            <div class="step-line"></div>
            <div class="step" id="step-ind-2"><div class="step-num">2</div><span>Map Columns</span></div>
            <div class="step-line"></div>
            <div class="step" id="step-ind-3"><div class="step-num">3</div><span>Period & Preview</span></div>
            <div class="step-line"></div>
            <div class="step" id="step-ind-4"><div class="step-num">4</div><span>Import</span></div>
        </div>

        <!-- Step 1: Upload -->
        <div id="s2b-1" class="card">
            <div class="drop-zone" id="dz-2b">
                <input type="file" id="fi-2b" accept=".json,.xlsx,.xls,.csv" style="display:none">
                <div class="drop-zone-icon">
                    <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M8 32v6a4 4 0 004 4h24a4 4 0 004-4v-6M24 6v24M16 14l8-8 8 8"/>
                    </svg>
                </div>
                <div class="drop-zone-text">Drop GSTR 2B file here</div>
                <div class="drop-zone-hint">JSON (GST Portal) — auto-parsed &nbsp;|&nbsp; Excel / CSV — column mapping shown</div>
                ${savedMappings.length > 0 ? `
                <div class="mt-2" style="font-size:0.78rem;color:var(--text-secondary)">
                    Saved templates: ${savedMappings.map(m => `<strong>${Fmt.escHtml(m.name)}</strong>`).join(', ')}
                </div>` : ''}
                <button class="btn btn-secondary mt-2" onclick="document.getElementById('fi-2b').click()">Browse File</button>
            </div>
            <div id="file-info-2b" class="file-info hidden"></div>
        </div>

        <!-- Step 2: Column Mapping (hidden initially) -->
        <div id="s2b-2" class="card hidden mt-2">
            <div class="card-header">
                <div>
                    <div class="card-title">Map Columns</div>
                    <div class="card-subtitle" id="map-subtitle-2b">Match your file's columns to GSTR 2B fields</div>
                </div>
                <div class="flex gap-sm">
                    ${savedMappings.length > 0 ? `
                    <select class="form-select" id="load-template-2b" style="width:auto"
                        onchange="Upload2BPage.loadTemplate(this.value, '${companyId}')">
                        <option value="">Load template…</option>
                        ${savedMappings.map(m => `<option value="${m.id}">${Fmt.escHtml(m.name)}</option>`).join('')}
                    </select>` : ''}
                    <button class="btn btn-secondary btn-sm" id="btn-save-template-2b">Save Template</button>
                </div>
            </div>
            <!-- Sheet tabs (hidden for single-sheet) -->
            <div id="sheet-tabs-2b" class="sheet-tabs hidden"></div>
            <!-- Mapping grid -->
            <div id="mapping-ui-2b" class="mapping-grid"></div>
            <div class="flex gap-sm mt-3">
                <button class="btn btn-secondary" onclick="Upload2BPage.reset()">Start Over</button>
                <button class="btn btn-primary" id="btn-to-preview-2b">Next: Preview</button>
            </div>
        </div>

        <!-- Step 3: Period & Preview -->
        <div id="s2b-3" class="card hidden mt-2">
            <div class="card-header"><div class="card-title">Period Detection & Preview</div></div>
            <div id="period-summary-2b" class="mb-3"></div>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:8px" id="fmt-detected-2b"></div>
            <div id="preview-2b" class="preview-wrapper"></div>
            <div class="flex gap-sm mt-3">
                <button class="btn btn-secondary" id="btn-back-to-map-2b">Back</button>
                <button class="btn btn-primary" id="btn-import-2b">Import Records</button>
            </div>
        </div>`;

        setupDragDrop(companyId, savedMappings);
    }

    // ── Drag / Drop ────────────────────────────────────────────────────────

    function setupDragDrop(companyId, savedMappings) {
        const dz = document.getElementById('dz-2b');
        const fi = document.getElementById('fi-2b');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => {
            if (fi.files[0]) handleFile(fi.files[0], companyId, savedMappings);
        });
        dz.addEventListener('click', (e) => { if (e.target.tagName !== 'BUTTON') fi.click(); });
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
        dz.addEventListener('drop', (e) => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0], companyId, savedMappings);
        });
    }

    // ── File handling ──────────────────────────────────────────────────────

    async function handleFile(file, companyId, savedMappings) {
        selectedFile = file;
        const info = document.getElementById('file-info-2b');
        if (info) {
            info.textContent = `${file.name}  •  ${(file.size / 1024).toFixed(1)} KB`;
            info.classList.remove('hidden');
        }

        const ext = file.name.split('.').pop().toLowerCase();

        if (ext === 'json') {
            fileFormat = 'json';
            try {
                App.toast('Parsing GST Portal JSON…', 'info', 2000);
                parsedData = await GSTParser.parse2B(file);
                if (parsedData.records.length === 0) {
                    App.toast('No records found in JSON file', 'warning'); return;
                }
                // Ensure each JSON record has a normalised returnPeriod
                for (const r of parsedData.records) {
                    r.returnPeriod = detectPeriod(r.returnPeriod || parsedData.period, r.invoiceDate);
                }
                document.getElementById('fmt-detected-2b').textContent =
                    `GST Portal JSON — ${parsedData.records.length} records`;
                renderPeriodSummary(parsedData.records, companyId);
                renderPreview(parsedData.records.slice(0, 10));
                showStep(3);
                wireImportButton(companyId);
                wireBackButton('json');
            } catch (err) {
                App.toast(`Parse error: ${err.message}`, 'error');
            }

        } else {
            fileFormat = 'excel';
            try {
                App.toast('Reading workbook…', 'info', 2000);
                allSheets = await ExcelUtil.readAllSheets(file);

                // Filter to sheets that actually have data
                const sheetsWithData = allSheets.filter(s => s.rows.length > 0);
                if (sheetsWithData.length === 0) {
                    App.toast('No data found in any sheet. Is this a valid Excel/CSV?', 'warning'); return;
                }

                if (sheetsWithData.length === 1) {
                    // Single sheet — go straight to mapping
                    selectedSheets = [sheetsWithData[0].sheetName];
                } else {
                    // Multi-sheet — auto-select known GST sheets, let user adjust
                    selectedSheets = sheetsWithData
                        .filter(s => AUTO_SELECT_SHEETS.some(re => re.test(s.sheetName)))
                        .map(s => s.sheetName);

                    // If nothing auto-matched, select all sheets with data
                    if (selectedSheets.length === 0) selectedSheets = sheetsWithData.map(s => s.sheetName);
                }

                // Build initial per-sheet mappings
                sheetMappings = {};
                for (const sh of sheetsWithData) {
                    sheetMappings[sh.sheetName] = autoDetect(sh.headers);
                }

                renderMappingStep(sheetsWithData, companyId, savedMappings);
                showStep(2);

            } catch (err) {
                App.toast(`Error reading file: ${err.message}`, 'error');
            }
        }
    }

    // ── Mapping step ───────────────────────────────────────────────────────

    function renderMappingStep(sheetsWithData, companyId, savedMappings) {
        const tabsEl   = document.getElementById('sheet-tabs-2b');
        const subtitle = document.getElementById('map-subtitle-2b');

        if (sheetsWithData.length === 1) {
            tabsEl.classList.add('hidden');
            subtitle.textContent = `Sheet: ${sheetsWithData[0].sheetName}`;
            activeTab = sheetsWithData[0].sheetName;
            renderMappingUI(activeTab);
        } else {
            // Show sheet selector checkboxes + tab bar
            tabsEl.classList.remove('hidden');
            subtitle.textContent = 'Select sheets to import and map each sheet\'s columns';
            activeTab = selectedSheets[0] || sheetsWithData[0].sheetName;
            renderSheetTabs(sheetsWithData);
        }

        // Wire buttons (clone to prevent duplicate listeners)
        const saveBtn = document.getElementById('btn-save-template-2b');
        if (saveBtn) {
            const fresh = saveBtn.cloneNode(true);
            saveBtn.parentNode.replaceChild(fresh, saveBtn);
            fresh.addEventListener('click', () => saveTemplate(companyId, savedMappings));
        }
        const nextBtn = document.getElementById('btn-to-preview-2b');
        if (nextBtn) {
            const fresh = nextBtn.cloneNode(true);
            nextBtn.parentNode.replaceChild(fresh, nextBtn);
            fresh.addEventListener('click', () => showMappedPreview(companyId));
        }
    }

    function renderSheetTabs(sheetsWithData) {
        const tabsEl = document.getElementById('sheet-tabs-2b');
        if (!tabsEl) return;

        tabsEl.innerHTML = sheetsWithData.map(s => {
            const isSel = selectedSheets.includes(s.sheetName);
            const isActive = s.sheetName === activeTab;
            return `
            <label class="sheet-tab ${isActive ? 'active' : ''}" id="stab-${escId(s.sheetName)}">
                <input type="checkbox" ${isSel ? 'checked' : ''}
                    onchange="Upload2BPage.toggleSheet('${Fmt.escHtml(s.sheetName)}', this.checked)">
                ${Fmt.escHtml(s.sheetName)}
                <span class="sheet-tab-count">${s.rows.length}</span>
            </label>`;
        }).join('');

        // Click on label (not checkbox) switches active tab + mapping view
        tabsEl.querySelectorAll('.sheet-tab').forEach(lbl => {
            lbl.addEventListener('click', function(e) {
                if (e.target.type === 'checkbox') return; // handled by onchange
                const name = this.querySelector('input[type=checkbox]').getAttribute('onchange').match(/'([^']+)'/)?.[1];
                if (!name) return;
                // decode HTML entity back
                const decoded = name.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
                switchTab(decoded);
            });
        });

        renderMappingUI(activeTab);
    }

    function switchTab(sheetName) {
        activeTab = sheetName;
        // Update tab active class
        const tabs = document.getElementById('sheet-tabs-2b');
        if (tabs) {
            tabs.querySelectorAll('.sheet-tab').forEach(t => t.classList.remove('active'));
            const tgt = document.getElementById('stab-' + escId(sheetName));
            if (tgt) tgt.classList.add('active');
        }
        renderMappingUI(sheetName);
    }

    function toggleSheet(sheetName, checked) {
        if (checked) {
            if (!selectedSheets.includes(sheetName)) selectedSheets.push(sheetName);
        } else {
            selectedSheets = selectedSheets.filter(s => s !== sheetName);
        }
        // Switch to this tab if checking it
        if (checked) switchTab(sheetName);
    }

    function renderMappingUI(sheetName) {
        const container = document.getElementById('mapping-ui-2b');
        if (!container) return;
        const sheet = allSheets.find(s => s.sheetName === sheetName);
        if (!sheet) return;
        const hdrs = sheet.headers;
        const mapping = sheetMappings[sheetName] || {};

        container.innerHTML = SYSTEM_FIELDS.map(f => {
            const matched = mapping[f.key];
            return `
            <div class="mapping-row">
                <div class="mapping-label">${f.label}</div>
                <div class="mapping-select">
                    <select class="form-select" id="map2b-${f.key}"
                        onchange="Upload2BPage.onMappingChange('${Fmt.escHtml(sheetName)}', '${f.key}', this.value)">
                        <option value="">— Not Mapped —</option>
                        ${hdrs.map(h => `<option value="${Fmt.escHtml(h)}" ${matched === h ? 'selected' : ''}>${Fmt.escHtml(h)}</option>`).join('')}
                    </select>
                </div>
                <div style="min-width:80px">
                    ${matched ? `<span class="badge-matched">✓ Auto</span>` : f.required ? `<span class="badge-warn">Required</span>` : ''}
                </div>
            </div>`;
        }).join('');
    }

    function onMappingChange(sheetName, field, value) {
        if (!sheetMappings[sheetName]) sheetMappings[sheetName] = {};
        if (value) sheetMappings[sheetName][field] = value;
        else delete sheetMappings[sheetName][field];

        const badge = document.querySelector(`#map2b-${field}`)?.closest('.mapping-row')?.querySelector('[class^="badge"]');
        if (badge) {
            badge.className = value ? 'badge-matched' : (SYSTEM_FIELDS.find(f => f.key === field)?.required ? 'badge-warn' : '');
            badge.textContent = value ? '✓' : (SYSTEM_FIELDS.find(f => f.key === field)?.required ? 'Required' : '');
        }
    }

    // ── Templates ──────────────────────────────────────────────────────────

    async function loadTemplate(templateId, companyId) {
        if (!templateId) return;
        const savedMappings = await GSTDb.mappings.getByCompany(companyId);
        const tmpl = savedMappings.find(m => m.id === templateId);
        if (!tmpl) return;
        // Apply to active tab (or all selected sheets if only one sheet)
        const targets = selectedSheets.length === 1 ? selectedSheets : [activeTab];
        for (const sn of targets) sheetMappings[sn] = Object.assign({}, tmpl.mapping);
        renderMappingUI(activeTab);
        App.toast(`Template "${tmpl.name}" applied to ${activeTab}`, 'success');
    }

    async function saveTemplate(companyId) {
        const name = prompt('Template name:', 'GSTR 2B Mapping');
        if (!name) return;
        await GSTDb.mappings.save(companyId, { name, mapping: sheetMappings[activeTab] || {} });
        App.toast(`Template "${name}" saved`, 'success');
    }

    // ── Preview ────────────────────────────────────────────────────────────

    function showMappedPreview(companyId) {
        if (selectedSheets.length === 0) {
            App.toast('Select at least one sheet to import', 'error'); return;
        }

        const allRecords = [];

        for (const sheetName of selectedSheets) {
            const sheet = allSheets.find(s => s.sheetName === sheetName);
            if (!sheet || sheet.rows.length === 0) continue;

            const mapping = sheetMappings[sheetName] || {};
            const missing = SYSTEM_FIELDS.filter(f => f.required && !mapping[f.key]);
            if (missing.length > 0) {
                // Switch to offending tab so user can fix it
                switchTab(sheetName);
                App.toast(`Sheet "${sheetName}": map required fields — ${missing.map(f => f.label).join(', ')}`, 'error');
                return;
            }

            const mapped = ExcelUtil.applyMapping(sheet.rows, mapping);
            for (const r of mapped) {
                allRecords.push({
                    supplierGstin: String(r.supplierGstin || '').toUpperCase().trim(),
                    supplierName:  String(r.supplierName  || ''),
                    invoiceNo:     String(r.invoiceNo     || '').trim(),
                    invoiceDate:   String(r.invoiceDate   || ''),
                    invoiceType:   String(r.invoiceType   || sheetName.toUpperCase()),
                    taxableValue:  parseFloat(String(r.taxableValue || '').replace(/,/g, '')) || 0,
                    igst:          parseFloat(String(r.igst  || '').replace(/,/g, '')) || 0,
                    cgst:          parseFloat(String(r.cgst  || '').replace(/,/g, '')) || 0,
                    sgst:          parseFloat(String(r.sgst  || '').replace(/,/g, '')) || 0,
                    cess:          parseFloat(String(r.cess  || '').replace(/,/g, '')) || 0,
                    invoiceValue:  parseFloat(String(r.invoiceValue || '').replace(/,/g, '')) || 0,
                    itcAvailable:  String(r.itcAvailable || 'Yes'),
                    sourceSheet:   sheetName,
                    sourceFile:    selectedFile ? selectedFile.name : '',
                });
            }
        }

        if (allRecords.length === 0) {
            App.toast('No valid records found across selected sheets. Check Supplier GSTIN column.', 'warning');
            return;
        }

        const sheetSummary = selectedSheets.map(sn => {
            const count = allRecords.filter(r => r.sourceSheet === sn).length;
            return `${sn} (${count})`;
        }).join(', ');

        // Detect/normalise returnPeriod on each record
        for (const r of allRecords) {
            r.returnPeriod = detectPeriod(r.returnPeriod, r.invoiceDate);
        }

        parsedData = { records: allRecords, format: 'excel' };

        document.getElementById('fmt-detected-2b').textContent =
            `Excel — ${selectedSheets.length} sheet(s): ${sheetSummary} — ${allRecords.length} records`;
        renderPeriodSummary(allRecords, companyId);
        renderPreview(allRecords.slice(0, 10));
        showStep(3);
        wireImportButton(companyId);
        wireBackButton('excel');
    }

    function renderPreview(rows) {
        const container = document.getElementById('preview-2b');
        if (!container || rows.length === 0) return;
        container.innerHTML = `
        <div class="table-container">
            <table>
                <thead><tr>
                    <th>GSTIN</th><th>Supplier</th><th>Invoice No</th><th>Date</th><th>Sheet</th>
                    <th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th>
                </tr></thead>
                <tbody>
                    ${rows.map(r => `<tr>
                        <td class="mono">${Fmt.escHtml(r.supplierGstin)}</td>
                        <td>${Fmt.escHtml(Fmt.truncate(r.supplierName, 18))}</td>
                        <td>${Fmt.escHtml(r.invoiceNo)}</td>
                        <td>${r.invoiceDate || '—'}</td>
                        <td><span class="badge badge-info">${Fmt.escHtml(r.sourceSheet || '—')}</span></td>
                        <td class="num">${Fmt.currency(r.cgst)}</td>
                        <td class="num">${Fmt.currency(r.sgst)}</td>
                        <td class="num">${Fmt.currency(r.igst)}</td>
                    </tr>`).join('')}
                </tbody>
            </table>
            ${parsedData && parsedData.records.length > 10
                ? `<p class="preview-note">Showing first 10 of ${parsedData.records.length} records</p>` : ''}
        </div>`;
    }

    // ── Import ─────────────────────────────────────────────────────────────

    function wireImportButton(companyId) {
        const btn = document.getElementById('btn-import-2b');
        if (!btn) return;
        const fresh = btn.cloneNode(true);
        btn.parentNode.replaceChild(fresh, btn);
        fresh.addEventListener('click', () => doImport(companyId));
    }

    function wireBackButton(from) {
        const btn = document.getElementById('btn-back-to-map-2b');
        if (!btn) return;
        const fresh = btn.cloneNode(true);
        btn.parentNode.replaceChild(fresh, btn);
        fresh.addEventListener('click', () => {
            if (from === 'excel') showStep(2);
            else reset();
        });
    }

    async function doImport(companyId) {
        if (!parsedData || parsedData.records.length === 0) {
            App.toast('No records to import', 'warning'); return;
        }

        const btn = document.getElementById('btn-import-2b');
        if (btn) { btn.disabled = true; btn.textContent = 'Importing…'; }

        try {
            // Group records by their resolved period.
            // Unresolved records use the fallback period chosen by the user.
            const fallbackPeriod = document.getElementById('period-fallback-2b')?.value || '';
            const groups = {};
            for (const r of parsedData.records) {
                const p = r.returnPeriod || fallbackPeriod;
                if (!p) continue;
                if (!groups[p]) groups[p] = [];
                groups[p].push(r);
            }

            const periods = Object.keys(groups);
            if (periods.length === 0) {
                App.toast('Cannot determine period for records. Please set a fallback period.', 'error');
                if (btn) { btn.disabled = false; btn.textContent = 'Import Records'; }
                return;
            }

            let totalImported = 0;
            for (const period of periods) {
                await GSTDb.gstr2b.deleteByPeriod(companyId, period);
                const count = await GSTDb.gstr2b.addRecords(companyId, period, groups[period]);
                totalImported += count;
            }

            if (selectedFile && periods.length === 1) {
                if (btn) btn.textContent = 'Saving file…';
                const fileRes = await Api.tryUploadFile(selectedFile, companyId, periods[0], 'gstr2b');
                if (fileRes) {
                    await GSTDb.uploadedFiles.save({
                        companyId, period: periods[0],
                        fileType: 'gstr2b',
                        originalName: fileRes.originalName,
                        serverFileName: fileRes.serverFileName,
                        size: fileRes.size,
                    });
                }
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

    // ── Period detection helpers ───────────────────────────────────────────

    /**
     * Normalise a period value to MMYYYY.
     * Accepts: "042026", "04/2026", "Apr-2026", "April 2026", "2026-04",
     *          a Date object, or an invoice date string (from which month is derived).
     */
    function detectPeriod(rawPeriod, invoiceDate) {
        if (rawPeriod) {
            const p = normalisePeriodString(String(rawPeriod).trim());
            if (p) return p;
        }
        // Fallback: derive from invoice date
        if (invoiceDate) {
            const d = parseAnyDate(String(invoiceDate));
            if (d) {
                const mm   = String(d.getMonth() + 1).padStart(2, '0');
                const yyyy = d.getFullYear();
                return mm + yyyy;
            }
        }
        return '';
    }

    const MONTH_NAME_MAP = {
        jan:'01',feb:'02',mar:'03',apr:'04',may:'05',jun:'06',
        jul:'07',aug:'08',sep:'09',oct:'10',nov:'11',dec:'12',
    };

    function normalisePeriodString(s) {
        // Already MMYYYY (e.g. "042026")
        if (/^\d{6}$/.test(s)) return s;
        // MM/YYYY or MM-YYYY
        let m = s.match(/^(\d{1,2})[\/\-](\d{4})$/);
        if (m) return m[1].padStart(2, '0') + m[2];
        // YYYY-MM or YYYY/MM
        m = s.match(/^(\d{4})[\/\-](\d{1,2})$/);
        if (m) return m[2].padStart(2, '0') + m[1];
        // MonName-YYYY or MonName YYYY  e.g. "Apr-2026", "April 2026"
        m = s.match(/^([A-Za-z]+)[\s\-\/](\d{4})$/);
        if (m) {
            const mon = MONTH_NAME_MAP[m[1].toLowerCase().slice(0, 3)];
            if (mon) return mon + m[2];
        }
        return '';
    }

    function parseAnyDate(s) {
        if (!s) return null;
        // Try DD/MM/YYYY or DD-MM-YYYY
        let m = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})$/);
        if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
        // Try YYYY-MM-DD
        m = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
        const d = new Date(s);
        return isNaN(d) ? null : d;
    }

    /**
     * Render the period summary card in Step 3.
     * If all records have a detected period → show breakdown table.
     * If some are undetected → show fallback period selector for those.
     */
    function renderPeriodSummary(records, companyId) {
        const el = document.getElementById('period-summary-2b');
        if (!el) return;

        const groups = {};
        let undetected = 0;
        for (const r of records) {
            if (r.returnPeriod) {
                groups[r.returnPeriod] = (groups[r.returnPeriod] || 0) + 1;
            } else {
                undetected++;
            }
        }

        const periods = Object.keys(groups).sort();
        const hasUndetected = undetected > 0;

        let html = `<div style="background:var(--surface-alt,#1e2235);border:1px solid var(--border);border-radius:8px;padding:16px">`;
        html += `<div style="font-weight:600;margin-bottom:10px;font-size:0.9rem">Periods Detected in File</div>`;

        if (periods.length > 0) {
            html += `<table style="width:100%;border-collapse:collapse;font-size:0.85rem">
                <thead><tr>
                    <th style="text-align:left;padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted)">Period</th>
                    <th style="text-align:right;padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted)">Records</th>
                    <th style="text-align:left;padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text-muted)">Will Import Into</th>
                </tr></thead><tbody>`;
            for (const p of periods) {
                html += `<tr>
                    <td style="padding:6px 10px">${Fmt.displayPeriod(p)}</td>
                    <td style="padding:6px 10px;text-align:right">${groups[p].toLocaleString()}</td>
                    <td style="padding:6px 10px;color:var(--success,#22c55e)">✓ ${p} DB</td>
                </tr>`;
            }
            html += `</tbody></table>`;
        }

        if (hasUndetected) {
            html += `<div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border)">
                <div style="color:var(--warning,#f59e0b);font-size:0.83rem;margin-bottom:8px">
                    ⚠ ${undetected} record(s) have no period detected.
                    Select a fallback period for them, or map the <strong>Return Period</strong> column and go back.
                </div>
                <div class="form-row" style="align-items:flex-end">
                    <div class="form-group" style="max-width:220px">
                        <label class="form-label">Fallback Period</label>
                        <select class="form-select" id="period-fallback-2b">
                            <option value="">— Skip undetected —</option>
                            ${Fmt.getReturnPeriods().map(p => `<option value="${p.value}">${p.label}</option>`).join('')}
                        </select>
                    </div>
                </div>
            </div>`;
        }

        if (periods.length === 0 && !hasUndetected) {
            html += `<p style="color:var(--text-muted);font-size:0.85rem">No records found.</p>`;
        }

        html += `</div>`;
        el.innerHTML = html;
    }

    async function removeExistingFile(companyId, period, fileType) {
        const existing = await GSTDb.uploadedFiles.getByPeriod(companyId, period);
        for (const f of existing.filter(f => f.fileType === fileType)) {
            await Api.deleteFile(f.serverFileName).catch(() => {});
            await GSTDb.uploadedFiles.remove(f.id);
        }
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    function autoDetect(hdrs) {
        const map = {};
        const patterns = {
            returnPeriod:  [/return.*period/i, /ret.*period/i, /rtnprd/i, /filing.*period/i, /^period$/i, /tax.*period/i, /month.*year/i],
            supplierGstin: [/gstin/i, /gst\s*no/i, /ctin/i, /vendor.*gstin/i, /party.*gstin/i, /supplier.*gstin/i],
            supplierName:  [/supplier.*name/i, /trade.*name/i, /vendor.*name/i, /party.*name/i, /trdnm/i],
            invoiceNo:     [/invoice.*no/i, /inv.*no/i, /bill.*no/i, /inum/i, /document.*no/i, /doc.*no/i, /^no\.?$/i, /^number$/i],
            invoiceDate:   [/invoice.*date/i, /inv.*date/i, /bill.*date/i, /^date$/i, /dt$/i],
            invoiceType:   [/invoice.*type/i, /^type$/i, /doc.*type/i],
            taxableValue:  [/taxable.*val/i, /taxable.*amt/i, /txval/i, /taxable/i],
            igst:          [/^igst$/i, /integrated.*gst/i, /iamt/i],
            cgst:          [/^cgst$/i, /central.*gst/i, /camt/i],
            sgst:          [/^sgst$/i, /state.*gst/i, /samt/i, /utgst/i],
            cess:          [/^cess$/i, /csamt/i],
            invoiceValue:  [/invoice.*val/i, /inv.*val/i, /total.*val/i, /^amount$/i, /val$/i],
            itcAvailable:  [/itc.*avail/i, /^itc$/i, /eligible/i],
        };
        for (const [field, list] of Object.entries(patterns)) {
            for (const re of list) {
                const found = hdrs.find(h => re.test(h));
                if (found) { map[field] = found; break; }
            }
        }
        return map;
    }

    function showStep(n) {
        document.getElementById('s2b-2')?.classList.toggle('hidden', n !== 2);
        document.getElementById('s2b-3')?.classList.toggle('hidden', n !== 3);
        [1, 2, 3, 4].forEach(i => {
            document.getElementById(`step-ind-${i}`)?.classList.toggle('active', i <= n);
        });
    }

    function escId(s) {
        return String(s).replace(/[^a-zA-Z0-9]/g, '_');
    }

    async function deletePeriod(companyId, period) {
        if (!confirm(`Delete all GSTR 2B data for ${Fmt.displayPeriod(period)}?`)) return;
        await GSTDb.gstr2b.deleteByPeriod(companyId, period);
        await App.refreshPeriods();
        App.toast(`Deleted 2B data for ${Fmt.displayPeriod(period)}`, 'info');
        render(document.getElementById('page-content'), companyId);
    }

    function reset() {
        allSheets = []; selectedSheets = []; sheetMappings = {}; activeTab = '';
        parsedData = null; selectedFile = null; fileFormat = '';
        document.getElementById('s2b-2')?.classList.add('hidden');
        document.getElementById('s2b-3')?.classList.add('hidden');
        document.getElementById('file-info-2b')?.classList.add('hidden');
        [1, 2, 3, 4].forEach(i => document.getElementById(`step-ind-${i}`)?.classList.toggle('active', i === 1));
    }

    function noCompanyMsg() {
        return `<div class="empty-state"><div class="empty-state-title">No Company Selected</div>
            <div class="empty-state-text">Please select or create a company first.</div>
            <button class="btn btn-primary" onclick="App.navigate('companies')">Manage Companies</button></div>`;
    }

    return { render, deletePeriod, reset, onMappingChange, loadTemplate, toggleSheet };
})();
