/**
 * api.js — HTTP client for server-side file operations
 *
 * Falls back gracefully if server-side upload fails
 * (records are still imported; only file storage is skipped).
 */

const Api = (() => {
    let _serverAvailable = null; // null = unchecked, true/false after check

    async function checkHealth() {
        try {
            const res = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
            _serverAvailable = res.ok;
        } catch {
            _serverAvailable = false;
        }
        return _serverAvailable;
    }

    /**
     * Upload a file to the server.
     * @param {File}   file
     * @param {string} companyId
     * @param {string} period      e.g. '102024'
     * @param {string} fileType    'gstr2b' | 'pr' | 'gstr3b'
     * @returns {{ serverFileName, originalName, size }} or throws
     */
    async function uploadFile(file, companyId, period, fileType) {
        const fd = new FormData();
        fd.append('file',      file);
        fd.append('companyId', companyId);
        fd.append('period',    period);
        fd.append('fileType',  fileType);

        const res = await fetch('/api/upload', { method: 'POST', body: fd });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ error: 'Upload failed' }));
            throw new Error(err.error || 'Upload failed');
        }
        return res.json();
    }

    /**
     * Trigger browser download of a stored file.
     * @param {string} serverFileName  e.g. '102024_gstr2b_1698754321.xlsx'
     * @param {string} originalName    e.g. 'GSTR2B.xlsx'
     */
    function downloadFile(serverFileName, originalName) {
        const url = `/api/files/${encodeURIComponent(serverFileName)}?name=${encodeURIComponent(originalName)}`;
        const a   = document.createElement('a');
        a.href     = url;
        a.download = originalName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    }

    /**
     * Delete a file from the server.
     * @param {string} serverFileName
     */
    async function deleteFile(serverFileName) {
        const res = await fetch(`/api/files/${encodeURIComponent(serverFileName)}`, { method: 'DELETE' });
        if (!res.ok) {
            const err = await res.json().catch(() => ({ error: 'Delete failed' }));
            throw new Error(err.error || 'Delete failed');
        }
        return res.json();
    }

    /**
     * Try to upload a file; silently skip if server is unreachable.
     * Returns the server response or null on failure.
     */
    async function tryUploadFile(file, companyId, period, fileType) {
        try {
            return await uploadFile(file, companyId, period, fileType);
        } catch (err) {
            console.warn('[Api] File upload skipped:', err.message);
            return null;
        }
    }

    return { checkHealth, uploadFile, tryUploadFile, downloadFile, deleteFile };
})();
