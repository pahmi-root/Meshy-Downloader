// ==UserScript==
// @name         Meshy Model Downloader
// @namespace    http://tampermonkey.net/
// @version      0.0.1
// @description  Capture Meshy model, download as GLB or OBJ+MTL+Texture (ZIP)
// @author       pahmi-root
// @match        https://*.meshy.ai/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const script = document.createElement('script');
    script.textContent = `(${pageScript.toString()})();`;
    (document.head || document.documentElement).appendChild(script);
    script.remove();

    function pageScript() {
        if (window.__meshyInjectorV16) return;
        window.__meshyInjectorV16 = true;

        let capturedBlob = null;
        let isConverting = false;

        const log = (tag, msg) => console.log('%c[Meshy:' + tag + ']', 'color:#0f0;font-weight:bold;', msg);

        const isGLB = (buf) => {
            if (!buf || buf.byteLength < 4) return false;
            try { return new DataView(buf).getUint32(0, true) === 0x46546C67; }
            catch(e) { return false; }
        };

        const getBaseName = () => {
            const h1 = document.querySelector('h1');
            const raw = h1 ? h1.textContent.trim() : 'model_meshy_' + Date.now();
            return raw.replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-').replace(/\s+/g, '_');
        };

        const unduh = (blob, filename) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = filename;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        };

        const simpanGLB = (glbBlob, src) => {
            if (capturedBlob && Math.abs(capturedBlob.size - glbBlob.size) < 100) return;
            capturedBlob = glbBlob;
            log('CAPTURED', '✅ GLB ready (' + src + ') — ' + (glbBlob.size / 1024).toFixed(0) + ' KB');
            if (typeof updateButtons === 'function') updateButtons();
        };

        // ─── IMPORTMAP ────────────────────────────────────────────────────────
        if (!document.querySelector('script[type="importmap"][data-meshy]')) {
            const im = document.createElement('script');
            im.type = 'importmap';
            im.setAttribute('data-meshy', '1');
            im.textContent = JSON.stringify({
                imports: {
                    "three": "https://unpkg.com/three@0.160.0/build/three.module.js",
                    "three/addons/": "https://unpkg.com/three@0.160.0/examples/jsm/",
                    "jszip": "https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm"
                }
            });
            (document.head || document.documentElement).appendChild(im);
            log('INIT', 'Importmap injected');
        }

        // ─── HOOK WORKER ──────────────────────────────────────────────────────
        const _Worker = window.Worker;

        function wrapWorkerMessage(e) {
            const d = e.data;
            if (!d) return;
            try {
                if (d.type === 'process' && d.success && d.data) {
                    const buf = d.data;
                    if (buf && buf.byteLength && isGLB(buf)) {
                        const copy = buf.slice ? buf.slice(0) : new Uint8Array(buf).buffer;
                        if (isGLB(copy)) {
                            log('MSG', 'GLB from Worker (' + copy.byteLength + ' bytes)');
                            simpanGLB(new Blob([copy], {type:'model/gltf-binary'}), 'msg');
                        }
                    }
                }
            } catch(err) {}
        }

        window.Worker = function(url, opts) {
            const w = new _Worker(url, opts);
            try {
                const origAEL = w.addEventListener.bind(w);
                const origRAEL = w.removeEventListener.bind(w);
                const handlers = new Set();

                w.addEventListener = function(type, listener, opts) {
                    if (type === 'message') {
                        const wrapped = function(e) {
                            wrapWorkerMessage(e);
                            return listener.call(this, e);
                        };
                        handlers.add({ orig: listener, wrapped });
                        return origAEL(type, wrapped, opts);
                    }
                    return origAEL(type, listener, opts);
                };

                w.removeEventListener = function(type, listener, opts) {
                    if (type === 'message') {
                        for (const h of handlers) {
                            if (h.orig === listener) return origRAEL(type, h.wrapped, opts);
                        }
                    }
                    return origRAEL(type, listener, opts);
                };

                let _onmessage = null;
                Object.defineProperty(w, 'onmessage', {
                    configurable: true,
                    get() { return _onmessage; },
                    set(fn) {
                        _onmessage = fn;
                        if (typeof fn === 'function') {
                            origAEL('message', function(e) {
                                wrapWorkerMessage(e);
                                return _onmessage.call(this, e);
                            });
                        }
                    }
                });
            } catch(e) { log('ERR', 'Worker hook: ' + e.message); }
            return w;
        };
        window.Worker.prototype = _Worker.prototype;
        Object.defineProperty(window.Worker, Symbol.hasInstance, {
            value: inst => inst instanceof _Worker
        });

        // ─── HOOK XHR ─────────────────────────────────────────────────────────
        const _XHR = window.XMLHttpRequest;
        window.XMLHttpRequest = function() {
            const xhr = new _XHR();
            const _open = xhr.open;
            let url = '';
            xhr.open = function(m, u) { url = u; return _open.apply(xhr, arguments); };
            xhr.addEventListener('load', function() {
                const match = url.includes('model.meshy') || url.includes('.glb') || url.includes('cdn-models');
                if (!match) return;
                log('XHR', 'Intercepted: ' + String(url).slice(-50));
                try {
                    if (xhr.responseType === 'arraybuffer' && xhr.response && isGLB(xhr.response)) {
                        simpanGLB(new Blob([xhr.response.slice(0)], {type:'model/gltf-binary'}), 'XHR');
                    } else if (xhr.responseType === 'blob' && xhr.response) {
                        xhr.response.arrayBuffer().then(b => {
                            if (isGLB(b)) simpanGLB(new Blob([b], {type:'model/gltf-binary'}), 'XHR-blob');
                        }).catch(() => {});
                    }
                } catch(e) {}
            });
            return xhr;
        };
        window.XMLHttpRequest.prototype = _XHR.prototype;

        // ─── HOOK fetch ───────────────────────────────────────────────────────
        const _fetch = window.fetch;
        window.fetch = async function(input) {
            const url = typeof input === 'string' ? input : (input && input.url) || String(input);
            const match = url.includes('model.meshy') || url.includes('.glb') || url.includes('cdn-models');
            const p = _fetch.apply(this, arguments);
            if (!match) return p;
            return p.then(async resp => {
                try {
                    const buf = await resp.clone().arrayBuffer();
                    if (isGLB(buf)) simpanGLB(new Blob([buf], {type:'model/gltf-binary'}), 'fetch');
                } catch(e) {}
                return resp;
            });
        };

        // ─── HOOK createObjectURL ─────────────────────────────────────────────
        const _cOU = URL.createObjectURL.bind(URL);
        URL.createObjectURL = function(blob) {
            const url = _cOU(blob);
            try {
                if ((blob instanceof Blob || blob instanceof File) && blob.size > 100000) {
                    if (blob.type === 'model/gltf-binary') simpanGLB(blob, 'cOU');
                    else blob.arrayBuffer().then(buf => {
                        if (isGLB(buf)) simpanGLB(new Blob([buf], {type:'model/gltf-binary'}), 'cOU-magic');
                    }).catch(() => {});
                }
            } catch(e) {}
            return url;
        };

        // ─── CONVERT TO OBJ + MTL + TEXTURES (ZIP) ────────────────────────────
        async function convertToOBJ() {
            if (!capturedBlob) { alert('No model captured yet.'); return; }
            if (isConverting) { alert('Conversion in progress...'); return; }
            isConverting = true;
            setFormatStatus('⏳ Parsing GLB...');

            try {
                const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
                const { OBJExporter } = await import('three/addons/exporters/OBJExporter.js');

                const loader = new GLTFLoader();
                const ab = await capturedBlob.arrayBuffer();
                const gltf = await new Promise((res, rej) => loader.parse(ab, '', res, rej));

                setFormatStatus('⏳ Extracting textures...');
                const textures = await extractTextures(gltf);
                log('TEXTURE', 'Total: ' + textures.length + ' files');

                setFormatStatus('⏳ Writing MTL...');
                const mtlText = buildMTL(gltf, textures);

                setFormatStatus('⏳ Writing OBJ...');
                const objText = new OBJExporter().parse(gltf.scene);
                const baseName = getBaseName();
                const objWithMtl = 'mtllib ' + baseName + '.mtl\n' + objText;

                setFormatStatus('⏳ Creating ZIP...');
                const JSZip = (await import('jszip')).default;
                const zip = new JSZip();
                zip.file(baseName + '.obj', objWithMtl);
                zip.file(baseName + '.mtl', mtlText);
                textures.forEach(t => zip.file(t.name, t.blob));

                const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
                unduh(zipBlob, baseName + '.zip');
                log('SUCCESS', '✅ ZIP (' + (zipBlob.size / 1024).toFixed(0) + ' KB) — ' + textures.length + ' textures');

                setFormatStatus('✅ ZIP downloaded!', '#00cc44');
                setTimeout(() => resetFormatButton(), 2000);
            } catch(e) {
                log('ERROR', '❌ ' + e.message);
                console.error(e);
                alert('OBJ conversion failed:\n' + e.message);
                resetFormatButton();
            } finally {
                isConverting = false;
            }
        }

        // ─── EXTRACT TEXTURES FROM GLB ────────────────────────────────────────
        async function extractTextures(gltf) {
            const textures = [];
            const seen = new Set();
            const images = gltf.parser.json.images || [];
            const promises = [];

            for (let idx = 0; idx < images.length; idx++) {
                const p = (async () => {
                    try {
                        const texData = await gltf.parser.getDependency('texture', idx);
                        const imgObj = texData.image || texData.source?.data;
                        if (!imgObj) return;

                        const mime = texData.source?.mimeType || 'image/png';
                        const ext = mime === 'image/jpeg' ? 'jpg' : 'png';
                        let filename = images[idx].name || images[idx].uri;
                        if (!filename || filename.startsWith('data:')) filename = `texture_${idx}.${ext}`;
                        else {
                            filename = filename.split('/').pop();
                            if (!filename.includes('.')) filename += '.' + ext;
                        }

                        const key = filename + '_' + idx;
                        if (seen.has(key)) return;
                        seen.add(key);

                        let blob;
                        if (imgObj instanceof ImageBitmap || imgObj instanceof HTMLImageElement || imgObj instanceof HTMLCanvasElement) {
                            const canvas = document.createElement('canvas');
                            canvas.width = imgObj.width;
                            canvas.height = imgObj.height;
                            canvas.getContext('2d').drawImage(imgObj, 0, 0);
                            blob = await new Promise(r => canvas.toBlob(r, mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.95));
                        } else if (imgObj instanceof Uint8Array || imgObj instanceof ArrayBuffer) {
                            blob = new Blob([imgObj], { type: mime });
                        }
                        if (blob) textures.push({ name: filename, blob });
                    } catch(e) { log('TEXTURE', 'skip ' + idx + ': ' + e.message); }
                })();
                promises.push(p);
            }
            await Promise.all(promises);
            return textures;
        }

        // ─── BUILD MTL FILE ───────────────────────────────────────────────────
        function buildMTL(gltf, textures) {
            const lines = ['# MTL generated by Meshy Downloader', ''];
            const matMap = new Map();

            gltf.scene.traverse((obj) => {
                if (!obj.isMesh) return;
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach(mat => {
                    if (!mat || matMap.has(mat)) return;
                    const matName = (mat.name || 'material_' + matMap.size).replace(/\s+/g, '_');
                    matMap.set(mat, matName);

                    lines.push('newmtl ' + matName);
                    lines.push('Ka 1.000 1.000 1.000');
                    lines.push('Kd 1.000 1.000 1.000');
                    lines.push('Ks 0.000 0.000 0.000');
                    lines.push('d 1.0');
                    lines.push('illum 2');

                    if (mat.map && textures.length > 0) {
                        const imgIdx = gltf.parser.json.images?.findIndex(im => {
                            const uri = im.uri || '';
                            return uri.includes(mat.map.name);
                        });
                        if (imgIdx >= 0 && textures[imgIdx]) lines.push('map_Kd ' + textures[imgIdx].name);
                        else lines.push('map_Kd ' + textures[0].name);
                    }
                    lines.push('');
                });
            });
            return lines.join('\n');
        }

        // ─── UI ───────────────────────────────────────────────────────────────
        let containerEl, downloadBtnEl, formatBtnEl, menuEl;

        function setFormatStatus(text, color) {
            if (formatBtnEl) {
                formatBtnEl.innerHTML = '<span>' + text + '</span><span class="meshy-chevron">▼</span>';
                formatBtnEl.disabled = true;
                formatBtnEl.style.background = color || '#ff8800';
                formatBtnEl.style.cursor = 'wait';
            }
        }

        function resetFormatButton() {
            updateButtons();
        }

        function updateButtons() {
            if (!downloadBtnEl || !formatBtnEl) return;

            if (capturedBlob) {
                downloadBtnEl.disabled = false;
                downloadBtnEl.style.background = '#00cc44';
                downloadBtnEl.style.cursor = 'pointer';
                downloadBtnEl.innerHTML = '<span>⬇ Download GLB</span>';

                formatBtnEl.disabled = false;
                formatBtnEl.style.background = '#333';
                formatBtnEl.style.cursor = 'pointer';
                formatBtnEl.innerHTML = '<span>Other Formats</span><span class="meshy-chevron">▼</span>';
            } else {
                downloadBtnEl.disabled = true;
                downloadBtnEl.style.background = '#555';
                downloadBtnEl.style.cursor = 'default';
                downloadBtnEl.innerHTML = '<span>⏳ Waiting for model...</span>';

                formatBtnEl.disabled = true;
                formatBtnEl.style.background = '#555';
                formatBtnEl.style.cursor = 'default';
                formatBtnEl.innerHTML = '<span>Other Formats</span><span class="meshy-chevron">▼</span>';
            }
        }

        function toggleMenu(show) {
            if (!menuEl) return;
            menuEl.style.display = show ? 'block' : 'none';
            const chev = formatBtnEl.querySelector('.meshy-chevron');
            if (chev) chev.classList.toggle('open', show);
        }

        function addUI() {
            if (containerEl) return;
            if (!document.querySelector('canvas')) { setTimeout(addUI, 1000); return; }

            // Inject CSS
            if (!document.getElementById('meshy-style')) {
                const st = document.createElement('style');
                st.id = 'meshy-style';
                st.textContent = `
                    @keyframes meshyFadeIn {
                        from { opacity: 0; transform: translateY(6px); }
                        to { opacity: 1; transform: translateY(0); }
                    }
                    .meshy-container {
                        position: fixed;
                        bottom: 24px;
                        right: 24px;
                        z-index: 999999;
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
                        display: flex;
                        flex-direction: column;
                        gap: 8px;
                        align-items: stretch;
                    }
                    .meshy-btn {
                        padding: 13px 22px;
                        border: none;
                        border-radius: 10px;
                        font-weight: 600;
                        font-size: 14px;
                        color: #fff;
                        background: #555;
                        cursor: default;
                        min-width: 220px;
                        text-align: left;
                        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
                        transition: background 0.15s, transform 0.08s;
                        font-family: inherit;
                        display: flex;
                        align-items: center;
                        justify-content: space-between;
                        gap: 12px;
                    }
                    .meshy-btn:not(:disabled):hover {
                        filter: brightness(1.1);
                        transform: translateY(-1px);
                    }
                    .meshy-btn:not(:disabled):active {
                        transform: translateY(0);
                    }
                    .meshy-chevron {
                        transition: transform 0.2s;
                        font-size: 11px;
                        opacity: 0.85;
                    }
                    .meshy-chevron.open {
                        transform: rotate(180deg);
                    }
                    .meshy-menu {
                        display: none;
                        position: absolute;
                        bottom: calc(100% + 8px);
                        right: 0;
                        background: #fff;
                        border-radius: 10px;
                        box-shadow: 0 8px 24px rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.08);
                        overflow: hidden;
                        min-width: 240px;
                        animation: meshyFadeIn 0.15s ease-out;
                    }
                    .meshy-menu-item {
                        padding: 14px 18px;
                        cursor: pointer;
                        font-size: 14px;
                        color: #222;
                        display: flex;
                        align-items: center;
                        gap: 12px;
                        transition: background 0.12s;
                        border-bottom: 1px solid #f0f0f0;
                    }
                    .meshy-menu-item:last-child { border-bottom: none; }
                    .meshy-menu-item:hover { background: #f5f8ff; }
                    .meshy-menu-item:active { background: #e6efff; }
                    .meshy-menu-icon { font-size: 20px; }
                    .meshy-menu-title { font-weight: 600; }
                    .meshy-menu-desc { font-size: 11px; color: #888; margin-top: 2px; }
                    .meshy-wrapper {
                        position: relative;
                    }
                `;
                document.head.appendChild(st);
            }

            containerEl = document.createElement('div');
            containerEl.className = 'meshy-container';

            // ── Tombol Download GLB (langsung unduh) ──
            downloadBtnEl = document.createElement('button');
            downloadBtnEl.className = 'meshy-btn';
            downloadBtnEl.innerHTML = '<span>⏳ Waiting for model...</span>';
            downloadBtnEl.disabled = true;
            downloadBtnEl.onclick = () => {
                if (!capturedBlob) return;
                unduh(capturedBlob, getBaseName() + '.glb');
                log('DOWNLOAD', '💾 GLB downloaded manually');
            };

            // ── Wrapper untuk tombol format + menu ──
            const formatWrapper = document.createElement('div');
            formatWrapper.className = 'meshy-wrapper';

            menuEl = document.createElement('div');
            menuEl.className = 'meshy-menu';

            const options = [
                {
                    icon: '📐',
                    title: 'OBJ + Textures',
                    desc: 'OBJ + MTL + image files (ZIP)',
                    action: () => convertToOBJ()
                }
                // Tambah format lain di sini nanti
            ];

            options.forEach(opt => {
                const item = document.createElement('div');
                item.className = 'meshy-menu-item';
                item.innerHTML = `
                    <span class="meshy-menu-icon">${opt.icon}</span>
                    <div>
                        <div class="meshy-menu-title">${opt.title}</div>
                        <div class="meshy-menu-desc">${opt.desc}</div>
                    </div>
                `;
                item.onclick = (e) => {
                    e.stopPropagation();
                    toggleMenu(false);
                    opt.action();
                };
                menuEl.appendChild(item);
            });

            formatBtnEl = document.createElement('button');
            formatBtnEl.className = 'meshy-btn';
            formatBtnEl.innerHTML = '<span>Other Formats</span><span class="meshy-chevron">▼</span>';
            formatBtnEl.disabled = true;
            formatBtnEl.onclick = (e) => {
                e.stopPropagation();
                if (formatBtnEl.disabled) return;
                const isOpen = menuEl.style.display === 'block';
                toggleMenu(!isOpen);
            };

            formatWrapper.appendChild(menuEl);
            formatWrapper.appendChild(formatBtnEl);

            containerEl.appendChild(downloadBtnEl);
            containerEl.appendChild(formatWrapper);
            document.body.appendChild(containerEl);

            // Close menu when clicking outside
            document.addEventListener('click', () => toggleMenu(false));

            log('UI', 'Buttons ready — wait for model, then download');
            updateButtons();
        }

        setTimeout(addUI, 2000);
    }
})();