/**
 * setup.js — First-run setup page: configure storage path
 */

const SetupPage = (() => {

    function render(container) {
        container.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:center;min-height:70vh;padding:32px">
            <div style="background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:40px;max-width:520px;width:100%;box-shadow:var(--shadow-lg)">
                <div style="text-align:center;margin-bottom:32px">
                    <div style="width:56px;height:56px;border-radius:16px;background:linear-gradient(135deg,#3b82f6,#8b5cf6);display:flex;align-items:center;justify-content:center;margin:0 auto 16px">
                        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round">
                            <path d="M4 20v-2a4 4 0 014-4h12a4 4 0 014 4v2"/>
                            <path d="M8 8h12M8 12h8"/>
                            <rect x="2" y="4" width="24" height="20" rx="3" stroke="#fff" stroke-width="1.5" fill="none"/>
                        </svg>
                    </div>
                    <h2 style="font-size:1.4rem;font-weight:700;margin:0 0 8px">Welcome to GST Recon v3</h2>
                    <p style="color:var(--text-muted);font-size:0.9rem;margin:0">
                        To get started, choose a folder where your reconciliation data will be stored.
                        All SQLite databases, source files, and backups will be organised here automatically.
                    </p>
                </div>

                <div style="background:var(--surface-alt,#f8fafc);border:1px solid var(--border);border-radius:8px;padding:16px;margin-bottom:24px;font-size:0.82rem;color:var(--text-muted);line-height:1.6">
                    <strong style="color:var(--text)">Folder structure created for you:</strong><br>
                    <code style="font-size:0.78rem">[YourFolder] / [Entity] / FY_2024-25 / 04_Apr_2024 / live_reco_data.db</code>
                </div>

                <div class="form-group" style="margin-bottom:20px">
                    <label class="form-label">Storage Folder Path</label>
                    <input id="setup-path" type="text" class="form-input"
                        placeholder="e.g. C:\\GST_Data  or  D:\\Clients\\GST"
                        style="font-family:monospace;font-size:0.85rem"
                        autocomplete="off" spellcheck="false">
                    <div style="font-size:0.78rem;color:var(--text-muted);margin-top:6px">
                        The folder will be created if it does not exist.
                    </div>
                </div>

                <div id="setup-error" style="display:none;background:#fef2f2;border:1px solid #fecaca;color:#dc2626;border-radius:6px;padding:10px 14px;font-size:0.83rem;margin-bottom:16px"></div>

                <button id="setup-save-btn" class="btn btn-primary" style="width:100%;justify-content:center;font-size:0.95rem;padding:10px">
                    Save & Continue
                </button>
            </div>
        </div>`;

        document.getElementById('setup-path').addEventListener('keydown', e => {
            if (e.key === 'Enter') doSave();
        });
        document.getElementById('setup-save-btn').addEventListener('click', doSave);
    }

    async function doSave() {
        const pathInput = document.getElementById('setup-path');
        const errEl     = document.getElementById('setup-error');
        const btn       = document.getElementById('setup-save-btn');
        const base_storage_path = pathInput.value.trim();

        errEl.style.display = 'none';
        if (!base_storage_path) {
            errEl.textContent   = 'Please enter a folder path.';
            errEl.style.display = 'block';
            return;
        }

        btn.disabled    = true;
        btn.textContent = 'Saving…';

        try {
            const r = await fetch('/api/config/setup', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ base_storage_path }),
            });
            const data = await r.json();
            if (!r.ok) throw new Error(data.error || 'Setup failed');

            // Re-init app (navigate away from setup)
            App.toast('Storage path saved! Loading app…', 'success');
            setTimeout(() => window.location.reload(), 800);

        } catch (err) {
            errEl.textContent   = err.message;
            errEl.style.display = 'block';
            btn.disabled    = false;
            btn.textContent = 'Save & Continue';
        }
    }

    return { render };
})();
