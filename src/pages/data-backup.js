/**
 * data-backup.js — Backup & Restore Page
 *
 * Backup: Exports the entire IndexedDB (all companies, 2B, PR, 3B, tags,
 *         mappings, history) as a single JSON file. The user is prompted
 *         to choose a save location via showSaveFilePicker (File System
 *         Access API) with a download fallback.
 *
 * Restore: Reads a previously saved JSON backup and re-imports all stores.
 *          The user can choose to merge with existing data or wipe first.
 */

const DataBackupPage = (() => {

    const BACKUP_VERSION = 1;

    // ── Render ──────────────────────────────────────────────────────────

    async function render(container) {
        const hasFSA = typeof window.showSaveFilePicker === 'function';

        container.innerHTML = `
        <div class="section-header">
            <div>
                <div class="section-title">Backup &amp; Restore</div>
                <div class="section-subtitle">Save all your data to a file or restore from a previous backup</div>
            </div>
        </div>

        <!-- Backup card -->
        <div class="card mb-3">
            <div class="card-header">
                <div class="card-title">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-2px;margin-right:6px">
                        <path d="M2 11v2a1 1 0 001 1h10a1 1 0 001-1v-2M8 2v9M5 8l3 3 3-3"/>
                    </svg>
                    Save Backup
                </div>
                <div class="card-subtitle">Exports all companies, 2B data, Books data, 3B data, tags, templates and history</div>
            </div>
            <div style="padding: 20px 24px;">
                ${hasFSA
                    ? `<p style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:16px">
                        Your browser supports the File System Access API — you will be asked to <strong>choose the folder and filename</strong> where the backup is saved.
                       </p>`
                    : `<p style="font-size:0.85rem;color:var(--text-secondary);margin-bottom:16px">
                        The backup file will be sent to your browser's <strong>default Downloads folder</strong>. To change the download location, update your browser settings.
                       </p>`
                }
                <div id="backup-summary" style="margin-bottom:16px;font-size:0.82rem;color:var(--text-muted)">Loading data summary…</div>
                <button class="btn btn-primary" id="btn-backup">
                    <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 10v2a1 1 0 001 1h9a1 1 0 001-1v-2M7.5 2v8M5 7l2.5 2.5L10 7"/></svg>
                    ${hasFSA ? 'Choose Location &amp; Save Backup' : 'Download Backup'}
                </button>
            </div>
        </div>

        <!-- Restore card -->
        <div class="card">
            <div class="card-header">
                <div class="card-title">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-2px;margin-right:6px">
                        <path d="M2 5v-2a1 1 0 011-1h10a1 1 0 011 1v2M8 14V5M5 8l3-3 3 3"/>
                    </svg>
                    Restore from Backup
                </div>
                <div class="card-subtitle">Import a previously saved <code>.json</code> backup file</div>
            </div>
            <div style="padding: 20px 24px;">
                <div class="drop-zone" id="dz-restore" style="margin-bottom:16px">
                    <input type="file" id="fi-restore" accept=".json" style="display:none">
                    <div class="drop-zone-icon">
                        <svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path d="M6 28v4a3 3 0 003 3h22a3 3 0 003-3v-4M20 4v20M12 12l8-8 8 8"/>
                        </svg>
                    </div>
                    <div class="drop-zone-text" style="font-size:0.9rem">Drop backup JSON here</div>
                    <button class="btn btn-secondary mt-2" onclick="document.getElementById('fi-restore').click()">Browse File</button>
                </div>

                <div id="restore-preview" class="hidden">
                    <div class="card" style="background:var(--bg-secondary);margin-bottom:16px;padding:16px">
                        <div class="card-title" style="margin-bottom:8px">Backup Contents</div>
                        <div id="restore-info" style="font-size:0.82rem;color:var(--text-secondary)"></div>
                    </div>
                    <div class="form-group mb-3">
                        <label class="form-label">Restore Mode</label>
                        <div style="display:flex;flex-direction:column;gap:8px;margin-top:6px">
                            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem">
                                <input type="radio" name="restore-mode" value="merge" checked>
                                <strong>Merge</strong> — add records from backup, keep existing data
                            </label>
                            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;font-size:0.85rem">
                                <input type="radio" name="restore-mode" value="replace">
                                <strong>Replace</strong> — clear all existing data first, then import backup
                            </label>
                        </div>
                    </div>
                    <button class="btn btn-primary" id="btn-restore">
                        <svg width="15" height="15" viewBox="0 0 15 15" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 5v-2a1 1 0 011-1h9a1 1 0 011 1v2M7.5 13V5M5 7l2.5-2.5L10 7"/></svg>
                        Restore Data
                    </button>
                </div>
            </div>
        </div>`;

        loadSummary();
        setupRestoreZone();
        document.getElementById('btn-backup').addEventListener('click', doBackup);
    }

    // ── Backup summary ───────────────────────────────────────────────────

    async function loadSummary() {
        const el = document.getElementById('backup-summary');
        if (!el) return;
        try {
            const [companies, b2b, pr, g3b, tags, mappings, history] = await Promise.all([
                GSTDb.companies.getAll(),
                GSTDb.gstr2b.getByCompany ? null : null, // fetched below
                null, null, null, null, null,
            ]);

            // Fetch all records across all companies
            const allCompanies = await GSTDb.companies.getAll();
            let b2bCount = 0, prCount = 0, tagCount = 0;
            for (const c of allCompanies) {
                const [b, p, t] = await Promise.all([
                    GSTDb.gstr2b.getByCompany(c.id),
                    GSTDb.pr.getByCompany(c.id),
                    GSTDb.tags.getByCompany(c.id),
                ]);
                b2bCount += b.length;
                prCount  += p.length;
                tagCount += t.length;
            }

            el.innerHTML = `
            <div class="stats-grid" style="grid-template-columns:repeat(4,1fr);gap:8px">
                <div class="stat-card blue" style="padding:12px"><div class="stat-label">Companies</div><div class="stat-value" style="font-size:1.4rem">${allCompanies.length}</div></div>
                <div class="stat-card purple" style="padding:12px"><div class="stat-label">2B Records</div><div class="stat-value" style="font-size:1.4rem">${b2bCount.toLocaleString()}</div></div>
                <div class="stat-card green" style="padding:12px"><div class="stat-label">Books Records</div><div class="stat-value" style="font-size:1.4rem">${prCount.toLocaleString()}</div></div>
                <div class="stat-card orange" style="padding:12px"><div class="stat-label">Tags</div><div class="stat-value" style="font-size:1.4rem">${tagCount.toLocaleString()}</div></div>
            </div>`;
        } catch(err) {
            el.textContent = 'Could not load data summary.';
        }
    }

    // ── Backup ───────────────────────────────────────────────────────────

    async function doBackup() {
        const btn = document.getElementById('btn-backup');
        if (btn) { btn.disabled = true; btn.textContent = 'Preparing…'; }

        try {
            App.toast('Building backup…', 'info', 3000);

            const companies = await GSTDb.companies.getAll();
            const backup = {
                _version:  BACKUP_VERSION,
                _app:      'gst-recon-v2',
                _exportedAt: new Date().toISOString(),
                companies: [],
            };

            for (const company of companies) {
                const [b2b, pr, g3b, tags, mappings, history] = await Promise.all([
                    GSTDb.gstr2b.getByCompany(company.id),
                    GSTDb.pr.getByCompany(company.id),
                    GSTDb.gstr3b.getByCompany(company.id),
                    GSTDb.tags.getByCompany(company.id),
                    GSTDb.mappings.getByCompany(company.id),
                    GSTDb.history.getByCompany(company.id),
                ]);
                backup.companies.push({ company, b2b, pr, g3b, tags, mappings, history });
            }

            const json     = JSON.stringify(backup, null, 2);
            const fileName = `GST_Recon_Backup_${yyyymmdd()}.json`;

            const saved = await saveJsonFile(json, fileName);
            if (saved) App.toast(`Backup saved: ${saved}`, 'success');

        } catch(err) {
            App.toast(`Backup failed: ${err.message}`, 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = typeof window.showSaveFilePicker === 'function' ? 'Choose Location & Save Backup' : 'Download Backup'; }
        }
    }

    /**
     * Save a JSON string to a file.
     * Prompts for location via showSaveFilePicker; falls back to download.
     */
    async function saveJsonFile(json, fileName) {
        if (typeof window.showSaveFilePicker === 'function') {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: fileName,
                    types: [{
                        description: 'JSON Backup File',
                        accept: { 'application/json': ['.json'] },
                    }],
                });
                const writable = await handle.createWritable();
                await writable.write(json);
                await writable.close();
                return handle.name;
            } catch(err) {
                if (err.name === 'AbortError') return null; // user cancelled
                console.warn('showSaveFilePicker failed, falling back to download:', err);
            }
        }
        // Fallback
        const blob = new Blob([json], { type: 'application/json' });
        const url  = URL.createObjectURL(blob);
        const a    = document.createElement('a');
        a.href     = url;
        a.download = fileName;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        return fileName;
    }

    // ── Restore ──────────────────────────────────────────────────────────

    function setupRestoreZone() {
        const dz = document.getElementById('dz-restore');
        const fi = document.getElementById('fi-restore');
        if (!dz || !fi) return;

        fi.addEventListener('change', () => { if (fi.files[0]) loadRestorePreview(fi.files[0]); });
        dz.addEventListener('click',    (e) => { if (e.target.tagName !== 'BUTTON') fi.click(); });
        dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('drag-over'); });
        dz.addEventListener('dragleave',()  => dz.classList.remove('drag-over'));
        dz.addEventListener('drop',     (e) => {
            e.preventDefault(); dz.classList.remove('drag-over');
            if (e.dataTransfer.files[0]) loadRestorePreview(e.dataTransfer.files[0]);
        });
    }

    let pendingBackup = null;

    async function loadRestorePreview(file) {
        try {
            const text   = await file.text();
            const backup = JSON.parse(text);

            if (backup._app !== 'gst-recon-v2') {
                App.toast('This file is not a valid GST Recon v2 backup', 'error'); return;
            }

            pendingBackup = backup;

            let totalB2B = 0, totalPR = 0, totalTags = 0;
            for (const c of backup.companies) {
                totalB2B  += (c.b2b  || []).length;
                totalPR   += (c.pr   || []).length;
                totalTags += (c.tags || []).length;
            }

            const exportedDate = backup._exportedAt
                ? new Date(backup._exportedAt).toLocaleString('en-IN')
                : 'Unknown';

            document.getElementById('restore-info').innerHTML = `
            <table style="border-collapse:collapse;width:100%">
                <tr><td style="padding:4px 12px 4px 0;color:var(--text-muted)">Exported on</td><td><strong>${exportedDate}</strong></td></tr>
                <tr><td style="padding:4px 12px 4px 0;color:var(--text-muted)">Companies</td><td><strong>${backup.companies.length}</strong></td></tr>
                <tr><td style="padding:4px 12px 4px 0;color:var(--text-muted)">2B Records</td><td><strong>${totalB2B.toLocaleString()}</strong></td></tr>
                <tr><td style="padding:4px 12px 4px 0;color:var(--text-muted)">Books Records</td><td><strong>${totalPR.toLocaleString()}</strong></td></tr>
                <tr><td style="padding:4px 12px 4px 0;color:var(--text-muted)">Tags</td><td><strong>${totalTags.toLocaleString()}</strong></td></tr>
            </table>`;

            document.getElementById('restore-preview').classList.remove('hidden');

            // Wire restore button
            const btn = document.getElementById('btn-restore');
            if (btn) {
                const fresh = btn.cloneNode(true);
                btn.parentNode.replaceChild(fresh, btn);
                fresh.addEventListener('click', doRestore);
            }

        } catch(err) {
            App.toast(`Cannot read backup file: ${err.message}`, 'error');
        }
    }

    async function doRestore() {
        if (!pendingBackup) return;
        const mode = document.querySelector('input[name="restore-mode"]:checked')?.value || 'merge';

        const confirmMsg = mode === 'replace'
            ? 'This will DELETE all existing data and replace it with the backup. Are you sure?'
            : 'This will merge the backup with your existing data. Continue?';

        if (!confirm(confirmMsg)) return;

        const btn = document.getElementById('btn-restore');
        if (btn) { btn.disabled = true; btn.textContent = 'Restoring…'; }

        try {
            let imported = 0;

            for (const entry of pendingBackup.companies) {
                const { company, b2b, pr, g3b, tags, mappings, history } = entry;

                if (mode === 'replace') {
                    // Wipe existing data for this company (matched by GSTIN or name)
                    const existing = await GSTDb.companies.getAll();
                    const match = existing.find(c => c.gstin && c.gstin === company.gstin) ||
                                  existing.find(c => c.name  === company.name);
                    if (match) await GSTDb.companies.remove(match.id);
                }

                // Upsert company (use backup's id)
                await GSTDb.companies.create({ ...company });

                const cid = company.id;

                // Restore 2B records
                if (b2b && b2b.length > 0) {
                    // Group by period and use addRecords
                    const byPeriod = {};
                    for (const r of b2b) byPeriod[r.returnPeriod] = byPeriod[r.returnPeriod] || [];
                    for (const r of b2b) byPeriod[r.returnPeriod].push(r);
                    for (const [period, records] of Object.entries(byPeriod)) {
                        if (mode === 'replace') await GSTDb.gstr2b.deleteByPeriod(cid, period);
                        await GSTDb.gstr2b.addRecords(cid, period, records);
                        imported += records.length;
                    }
                }

                // Restore PR records
                if (pr && pr.length > 0) {
                    const byPeriod = {};
                    for (const r of pr) byPeriod[r.period] = byPeriod[r.period] || [];
                    for (const r of pr) byPeriod[r.period].push(r);
                    for (const [period, records] of Object.entries(byPeriod)) {
                        if (mode === 'replace') await GSTDb.pr.deleteByPeriod(cid, period);
                        await GSTDb.pr.addRecords(cid, period, records);
                        imported += records.length;
                    }
                }

                // Restore 3B records
                for (const r of (g3b || [])) {
                    await GSTDb.gstr3b.upsert(cid, r.period, r);
                }

                // Restore tags
                for (const t of (tags || [])) {
                    await GSTDb.tags.save(cid, t.period, t.supplierGstin, t.invoiceNo, t.tag, t.notes || '', t.claimedPeriod || '');
                }

                // Restore column mappings
                for (const m of (mappings || [])) {
                    await GSTDb.mappings.save(cid, m);
                }

                // Restore history snapshots
                for (const h of (history || [])) {
                    await GSTDb.history.save(cid, h);
                }
            }

            await App.refreshCompanySelector();
            await App.refreshPeriods();
            App.toast(`Restore complete — ${imported.toLocaleString()} records imported`, 'success');

            // Reset
            pendingBackup = null;
            document.getElementById('restore-preview').classList.add('hidden');
            const fi = document.getElementById('fi-restore');
            if (fi) fi.value = '';
            loadSummary();

        } catch(err) {
            App.toast(`Restore failed: ${err.message}`, 'error');
        } finally {
            const btn = document.getElementById('btn-restore');
            if (btn) { btn.disabled = false; btn.textContent = 'Restore Data'; }
        }
    }

    function yyyymmdd() {
        return new Date().toISOString().slice(0, 10).replace(/-/g, '');
    }

    return { render };
})();
