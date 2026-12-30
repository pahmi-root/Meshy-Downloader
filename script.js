// ==UserScript==
// @name         Meshy Model Downloader
// @namespace    http://tampermonkey.net/
// @version      0.0.2
// @description  Capture Meshy models (multi-format), download GLB/FBX/OBJ/STL/USDZ/3MF, convert GLB to OBJ/STL/PLY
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
        if (window.__meshyInjectorV17) return;
        window.__meshyInjectorV17 = true;

        const log = (tag, msg) => console.log('%c[Meshy:' + tag + ']', 'color:#0f0;font-weight:bold;', msg);

        // ─── STATE ────────────────────────────────────────────────────────────
        const captured = new Map(); // ext -> { blob, src, size }
        let capturedBlob = null;    // alias GLB (compat)
        let isConverting = false;
        let activeFormat = null;

        const FORMAT_INFO = {
            glb:  { label: 'GLB',  color: '#00cc44', mime: 'model/gltf-binary' },
            fbx:  { label: 'FBX',  color: '#2a7fff', mime: 'application/octet-stream' },
            obj:  { label: 'OBJ',  color: '#ff8800', mime: 'text/plain' },
            stl:  { label: 'STL',  color: '#9b59b6', mime: 'model/stl' },
            usdz: { label: 'USDZ', color: '#e67e22', mime: 'model/vnd.usdz+zip' },
            '3mf':{ label: '3MF',  color: '#16a085', mime: 'model/3mf' },
            blend:{ label: 'BLEND',color: '#f39c12', mime: 'application/octet-stream' },
            dxf:  { label: 'DXF',  color: '#e74c3c', mime: 'application/dxf' }
        };

        const CONVERT_TARGETS = ['obj', 'stl', 'ply'];

        // ─── MAGIC VALIDATORS ─────────────────────────────────────────────────
        const isGLB = (buf) => {
            if (!buf || buf.byteLength < 4) return false;
            try { return new DataView(buf).getUint32(0, true) === 0x46546C67; }
            catch(_) { return false; }
        };

        const isFBX = (buf) => {
            if (!buf || buf.byteLength < 23) return false;
            try {
                const head = new Uint8Array(buf, 0, 23);
                const sig = 'Kaydara FBX Binary  \x00';
                for (let i = 0; i < sig.length; i++) if (head[i] !== sig.charCodeAt(i)) return false;
                return true;
            } catch(_) { return false; }
        };

        const isZIP = (buf) => {
            if (!buf || buf.byteLength < 4) return false;
            try {
                const v = new DataView(buf).getUint32(0, true);
                return v === 0x04034b50;
            } catch(_) { return false; }
        };

        const isSTLBinary = (buf) => {
            if (!buf || buf.byteLength < 84) return false;
            try {
                const dv = new DataView(buf);
                const count = dv.getUint32(80, true);
                return buf.byteLength >= 84 + count * 50 && count > 0 && count < 50000000;
            } catch(_) { return false; }
        };

        const isSTLAscii = (buf) => {
            if (!buf || buf.byteLength < 15) return false;
            try {
                const head = new TextDecoder('ascii').decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
                return /^solid/i.test(head) && buf.byteLength < 200 * 1024 * 1024;
            } catch(_) { return false; }
        };

        const isOBJText = (buf) => {
            if (!buf || buf.byteLength < 10) return false;
            try {
                const sample = new TextDecoder('utf-8').decode(new Uint8Array(buf, 0, Math.min(2048, buf.byteLength)));
                return /(^|\n)\s*v\s+-?\d/.test(sample) && /(^|\n)\s*f\s+/.test(sample);
            } catch(_) { return false; }
        };

        const isDXFText = (buf) => {
            if (!buf || buf.byteLength < 6) return false;
            try {
                const sample = new TextDecoder('utf-8').decode(new Uint8Array(buf, 0, Math.min(1024, buf.byteLength)));
                return /SECTION/.test(sample) && /HEADER|ENTITIES/.test(sample);
            } catch(_) { return false; }
        };

        // Klasifikasi buffer → ext
        function detectFormat(buf) {
            if (isGLB(buf)) return 'glb';
            if (isFBX(buf)) return 'fbx';
            if (isZIP(buf)) {
                // USDZ / 3MF / BLEND semuanya ZIP; bedakan via nama file saja, default usdz
                return 'usdz';
            }
            if (isSTLBinary(buf) || isSTLAscii(buf)) return 'stl';
            if (isOBJText(buf)) return 'obj';
            if (isDXFText(buf)) return 'dxf';
            return null;
        }

        function detectFormatByUrl(url) {
            const m = String(url).split('?')[0].match(/\.([a-z0-9]+)$/i);
            if (!m) return null;
            const e = m[1].toLowerCase();
            if (FORMAT_INFO[e]) return e;
            return null;
        }

        // ─── CAPTURE ──────────────────────────────────────────────────────────
        function simpanBlob(buf, src, hintedExt) {
            try {
                const ext = hintedExt || detectFormat(buf);
                if (!ext) return;
                const size = buf.byteLength;
                const prev = captured.get(ext);
                if (prev && Math.abs(prev.size - size) < 100) return;
                const blob = new Blob([buf], { type: (FORMAT_INFO[ext] && FORMAT_INFO[ext].mime) || 'application/octet-stream' });
                captured.set(ext, { blob, src, size });
                if (ext === 'glb') capturedBlob = blob;
                log('CAPTURED', '✅ ' + ext.toUpperCase() + ' (' + src + ') — ' + (size / 1024).toFixed(0) + ' KB');
                if (typeof updateUI === 'function') updateUI();
            } catch(e) { log('ERR', 'capture: ' + e.message); }
        }

        const getBaseName = () => {
            const h1 = document.querySelector('h1');
            const raw = h1 ? h1.textContent.trim() : 'model_meshy_' + Date.now();
            return raw.replace(/[<>:"/\\|?*\x00-\x1F]+/g, '-').replace(/\s+/g, '_') || ('model_meshy_' + Date.now());
        };

        const unduh = (blob, filename) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url; a.download = filename;
            document.body.appendChild(a); a.click(); document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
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
                    if (buf && buf.byteLength) {
                        const copy = buf.slice ? buf.slice(0) : new Uint8Array(buf).buffer;
                        simpanBlob(copy, 'worker');
                    }
                }
            } catch(_) {}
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
        const MATCH_RE = /(model\.meshy|cdn-models|\.(glb|fbx|obj|stl|usdz|3mf|blend|dxf)(\?|$))/i;

        window.XMLHttpRequest = function() {
            const xhr = new _XHR();
            const _open = xhr.open;
            let url = '';
            xhr.open = function(m, u) { url = u; return _open.apply(xhr, arguments); };
            xhr.addEventListener('load', function() {
                if (!MATCH_RE.test(String(url))) return;
                log('XHR', 'Intercepted: ' + String(url).slice(-60));
                try {
                    if (xhr.responseType === 'arraybuffer' && xhr.response) {
                        simpanBlob(xhr.response.slice(0), 'xhr', detectFormatByUrl(url));
                    } else if (xhr.responseType === 'blob' && xhr.response) {
                        xhr.response.arrayBuffer().then(b => simpanBlob(b, 'xhr-blob', detectFormatByUrl(url))).catch(() => {});
                    }
                } catch(_) {}
            });
            return xhr;
        };
        window.XMLHttpRequest.prototype = _XHR.prototype;

        // ─── HOOK fetch ───────────────────────────────────────────────────────
        const _fetch = window.fetch;
        window.fetch = async function(input) {
            const url = typeof input === 'string' ? input : (input && input.url) || String(input);
            const p = _fetch.apply(this, arguments);
            if (!MATCH_RE.test(url)) return p;
            return p.then(async resp => {
                try {
                    const buf = await resp.clone().arrayBuffer();
                    simpanBlob(buf, 'fetch', detectFormatByUrl(url));
                } catch(_) {}
                return resp;
            });
        };

        // ─── HOOK createObjectURL ─────────────────────────────────────────────
        const _cOU = URL.createObjectURL.bind(URL);
        URL.createObjectURL = function(blob) {
            const url = _cOU(blob);
            try {
                if ((blob instanceof Blob || blob instanceof File) && blob.size > 50000) {
                    blob.arrayBuffer().then(buf => simpanBlob(buf, 'cOU')).catch(() => {});
                }
            } catch(_) {}
            return url;
        };

        // ─── OBJ WRITER (chunked) ─────────────────────────────────────────────
        function writeOBJ(gltf, baseName) {
            const parts = [];
            parts.push('mtllib ' + baseName + '.mtl\n');
            parts.push('# Generated by Meshy Downloader (chunked writer)\n');

            let voff = 1, vtoff = 1, vnoff = 1;
            let meshIdx = 0, totalVerts = 0, totalFaces = 0;

            const meshes = [];
            gltf.scene.updateMatrixWorld(true);
            gltf.scene.traverse(o => { if (o.isMesh && o.geometry) meshes.push(o); });
            const totalMeshes = Math.max(1, meshes.length);

            const CHUNK = 4096;

            for (const obj of meshes) {
                const geo = obj.geometry;
                const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
                const matName = ((mat && mat.name) || ('material_' + meshIdx)).replace(/\s+/g, '_');
                const g = geo.index ? geo.toNonIndexed() : geo;
                const pos = g.getAttribute('position');
                const nor = g.getAttribute('normal');
                const uv  = g.getAttribute('uv');
                if (!pos) continue;

                const e = obj.matrixWorld.elements;

                const tv = (i) => {
                    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
                    const wx = e[0]*x + e[4]*y + e[8]*z  + e[12];
                    const wy = e[1]*x + e[5]*y + e[9]*z  + e[13];
                    const wz = e[2]*x + e[6]*y + e[10]*z + e[14];
                    return wx + ' ' + wy + ' ' + wz;
                };
                const tn = (i) => {
                    const x = nor.getX(i), y = nor.getY(i), z = nor.getZ(i);
                    let nx = e[0]*x + e[4]*y + e[8]*z;
                    let ny = e[1]*x + e[5]*y + e[9]*z;
                    let nz = e[2]*x + e[6]*y + e[10]*z;
                    const len = Math.hypot(nx, ny, nz) || 1;
                    nx /= len; ny /= len; nz /= len;
                    return nx + ' ' + ny + ' ' + nz;
                };
                const tuv = (i) => {
                    if (!uv) return '0 0';
                    return uv.getX(i) + ' ' + (1 - uv.getY(i));
                };

                parts.push('\no ' + (obj.name || ('mesh_' + meshIdx)) + '\n');
                parts.push('usemtl ' + matName + '\n');

                const vCount = pos.count;

                for (let start = 0; start < vCount; start += CHUNK) {
                    const end = Math.min(vCount, start + CHUNK);
                    const lines = new Array(end - start);
                    for (let i = start; i < end; i++) lines[i - start] = 'v ' + tv(i);
                    parts.push(lines.join('\n') + '\n');
                }
                if (uv) {
                    for (let start = 0; start < vCount; start += CHUNK) {
                        const end = Math.min(vCount, start + CHUNK);
                        const lines = new Array(end - start);
                        for (let i = start; i < end; i++) lines[i - start] = 'vt ' + tuv(i);
                        parts.push(lines.join('\n') + '\n');
                    }
                }
                if (nor) {
                    for (let start = 0; start < vCount; start += CHUNK) {
                        const end = Math.min(vCount, start + CHUNK);
                        const lines = new Array(end - start);
                        for (let i = start; i < end; i++) lines[i - start] = 'vn ' + tn(i);
                        parts.push(lines.join('\n') + '\n');
                    }
                }

                const triCount = Math.floor(vCount / 3);
                for (let start = 0; start < triCount; start += CHUNK) {
                    const end = Math.min(triCount, start + CHUNK);
                    const lines = new Array(end - start);
                    for (let t = start; t < end; t++) {
                        const a = voff + t*3;
                        const b = voff + t*3 + 1;
                        const c = voff + t*3 + 2;
                        if (nor && uv) {
                            const ta = vtoff + t*3, tb = vtoff + t*3 + 1, tc = vtoff + t*3 + 2;
                            const na = vnoff + t*3, nb = vnoff + t*3 + 1, nc = vnoff + t*3 + 2;
                            lines[t - start] = 'f ' + a + '/' + ta + '/' + na + ' ' + b + '/' + tb + '/' + nb + ' ' + c + '/' + tc + '/' + nc;
                        } else if (nor) {
                            const na = vnoff + t*3, nb = vnoff + t*3 + 1, nc = vnoff + t*3 + 2;
                            lines[t - start] = 'f ' + a + '//' + na + ' ' + b + '//' + nb + ' ' + c + '//' + nc;
                        } else if (uv) {
                            const ta = vtoff + t*3, tb = vtoff + t*3 + 1, tc = vtoff + t*3 + 2;
                            lines[t - start] = 'f ' + a + '/' + ta + ' ' + b + '/' + tb + ' ' + c + '/' + tc;
                        } else {
                            lines[t - start] = 'f ' + a + ' ' + b + ' ' + c;
                        }
                    }
                    parts.push(lines.join('\n') + '\n');
                }

                voff += vCount;
                if (uv) vtoff += vCount;
                if (nor) vnoff += vCount;
                totalVerts += vCount;
                totalFaces += triCount;
                meshIdx++;

                if (meshIdx % 5 === 0) setFormatStatus('Writing OBJ (' + meshIdx + '/' + totalMeshes + ')…');
            }

            return { parts, totalVerts, totalFaces };
        }

        // ─── TEXTURE EXTRACT ──────────────────────────────────────────────────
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

        // ─── BUILD MTL ────────────────────────────────────────────────────────
        function buildMTL(gltf, textures) {
            const lines = ['# MTL generated by Meshy Downloader', ''];
            const matMap = new Map();
            let matIdx = 0;

            gltf.scene.traverse((obj) => {
                if (!obj.isMesh) return;
                const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
                mats.forEach(mat => {
                    if (!mat || matMap.has(mat)) return;
                    const matName = (mat.name || 'material_' + matIdx++).replace(/\s+/g, '_');
                    matMap.set(mat, matName);

                    lines.push('newmtl ' + matName);
                    lines.push('Ka 1.000 1.000 1.000');
                    lines.push('Kd 1.000 1.000 1.000');
                    lines.push('Ks 0.000 0.000 0.000');
                    lines.push('d 1.0');
                    lines.push('illum 2');

                    if (mat.map && textures.length > 0) {
                        const imgIdx = (gltf.parser.json.images || []).findIndex(im => {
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

        // ─── CONVERTERS ───────────────────────────────────────────────────────
        async function loadGLTF() {
            if (!capturedBlob) throw new Error('No GLB captured');
            const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
            const loader = new GLTFLoader();
            const ab = await capturedBlob.arrayBuffer();
            return await new Promise((res, rej) => loader.parse(ab, '', res, rej));
        }

        async function convertToOBJ() {
            if (isConverting) return;
            isConverting = true;
            setFormatStatus('⏳ Parsing GLB…');
            try {
                const gltf = await loadGLTF();
                setFormatStatus('⏳ Extracting textures…');
                const textures = await extractTextures(gltf);
                setFormatStatus('⏳ Writing MTL…');
                const mtlText = buildMTL(gltf, textures);
                setFormatStatus('⏳ Writing OBJ…');
                const baseName = getBaseName();
                const { parts, totalVerts, totalFaces } = writeOBJ(gltf, baseName);
                log('OBJ', 'verts=' + totalVerts + ' faces=' + totalFaces + ' parts=' + parts.length);

                setFormatStatus('⏳ Creating ZIP…');
                const JSZip = (await import('jszip')).default;
                const zip = new JSZip();
                zip.file(baseName + '.obj', new Blob(parts, { type: 'text/plain' }));
                zip.file(baseName + '.mtl', mtlText);
                textures.forEach(t => zip.file(t.name, t.blob));

                const zipBlob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
                unduh(zipBlob, baseName + '.zip');
                log('SUCCESS', '✅ OBJ ZIP ' + (zipBlob.size / 1024).toFixed(0) + ' KB');
                setFormatStatus('✅ OBJ ZIP saved', '#00cc44');
            } catch(e) {
                log('ERROR', '❌ ' + e.message);
                toast('OBJ conversion failed: ' + e.message);
            } finally {
                isConverting = false;
                setTimeout(resetFormatButton, 2000);
            }
        }

        async function convertToSTL() {
            if (isConverting) return;
            isConverting = true;
            setFormatStatus('⏳ Parsing GLB…');
            try {
                const gltf = await loadGLTF();
                const { STLExporter } = await import('three/addons/exporters/STLExporter.js');
                const exporter = new STLExporter();
                setFormatStatus('⏳ Writing STL…');
                const data = exporter.parse(gltf.scene, { binary: true });
                const blob = new Blob([data], { type: 'model/stl' });
                unduh(blob, getBaseName() + '.stl');
                log('SUCCESS', '✅ STL ' + (blob.size / 1024).toFixed(0) + ' KB');
                setFormatStatus('✅ STL saved', '#9b59b6');
            } catch(e) {
                log('ERROR', '❌ ' + e.message);
                toast('STL conversion failed: ' + e.message);
            } finally {
                isConverting = false;
                setTimeout(resetFormatButton, 2000);
            }
        }

        async function convertToPLY() {
            if (isConverting) return;
            isConverting = true;
            setFormatStatus('⏳ Parsing GLB…');
            try {
                const gltf = await loadGLTF();
                const { PLYExporter } = await import('three/addons/exporters/PLYExporter.js');
                const exporter = new PLYExporter();
                setFormatStatus('⏳ Writing PLY…');
                const data = await new Promise((res, rej) => {
                    exporter.parse(gltf.scene, (result) => res(result), { binary: true }, rej);
                });
                const blob = new Blob([data], { type: 'application/octet-stream' });
                unduh(blob, getBaseName() + '.ply');
                log('SUCCESS', '✅ PLY ' + (blob.size / 1024).toFixed(0) + ' KB');
                setFormatStatus('✅ PLY saved', '#1abc9c');
            } catch(e) {
                log('ERROR', '❌ ' + e.message);
                toast('PLY conversion failed: ' + e.message);
            } finally {
                isConverting = false;
                setTimeout(resetFormatButton, 2000);
            }
        }

        // ─── TOAST ────────────────────────────────────────────────────────────
        let toastEl = null, toastTimer = null;
        function toast(msg) {
            if (!toastEl) {
                toastEl = document.createElement('div');
                toastEl.className = 'meshy-toast';
                document.body.appendChild(toastEl);
            }
            toastEl.textContent = msg;
            toastEl.classList.add('is-visible');
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
        }

        // ─── UI ───────────────────────────────────────────────────────────────
        let containerEl, downloadBtnEl, formatBtnEl, menuEl, statusEl, badgesEl, fileEl;

        function setFormatStatus(text, color) {
            if (formatBtnEl) {
                formatBtnEl.innerHTML = '<span class="meshy-btn-label">' + text + '</span><span class="meshy-chevron">▼</span>';
                formatBtnEl.disabled = true;
                formatBtnEl.style.background = color || '#ff8800';
                formatBtnEl.style.cursor = 'wait';
            }
        }

        function resetFormatButton() { updateUI(); }

        function updateUI() {
            if (!downloadBtnEl || !formatBtnEl) return;

            const formats = Array.from(captured.keys());
            const glb = captured.get('glb');

            // Badges
            if (badgesEl) {
                badgesEl.innerHTML = '';
                formats.forEach(f => {
                    const b = document.createElement('span');
                    b.className = 'meshy-badge';
                    const info = FORMAT_INFO[f] || { label: f.toUpperCase(), color: '#888' };
                    b.style.background = info.color + '22';
                    b.style.borderColor = info.color + '66';
                    b.style.color = info.color;
                    b.textContent = info.label + ' · ' + (captured.get(f).size / 1024).toFixed(0) + 'K';
                    badgesEl.appendChild(b);
                });
            }

            // File name
            if (fileEl) fileEl.textContent = getBaseName();

            // Active format
            if (!activeFormat || !captured.has(activeFormat)) {
                activeFormat = glb ? 'glb' : (formats[0] || null);
            }

            if (formats.length) {
                downloadBtnEl.disabled = false;
                const info = FORMAT_INFO[activeFormat] || { label: (activeFormat || '?').toUpperCase(), color: '#00cc44' };
                downloadBtnEl.style.background = info.color;
                downloadBtnEl.style.cursor = 'pointer';
                downloadBtnEl.innerHTML =
                    '<span class="meshy-btn-label">⬇ Download ' + info.label + '</span>' +
                    '<span class="meshy-btn-sub">' + (captured.get(activeFormat).size / 1024).toFixed(0) + ' KB</span>';

                formatBtnEl.disabled = false;
                formatBtnEl.style.background = 'rgba(255,255,255,0.08)';
                formatBtnEl.style.cursor = 'pointer';
                formatBtnEl.innerHTML = '<span class="meshy-btn-label">Other Formats</span><span class="meshy-chevron">▼</span>';
            } else {
                downloadBtnEl.disabled = true;
                downloadBtnEl.style.background = 'rgba(255,255,255,0.06)';
                downloadBtnEl.style.cursor = 'default';
                downloadBtnEl.innerHTML = '<span class="meshy-btn-label">⏳ Waiting for model…</span>';

                formatBtnEl.disabled = true;
                formatBtnEl.style.background = 'rgba(255,255,255,0.06)';
                formatBtnEl.style.cursor = 'default';
                formatBtnEl.innerHTML = '<span class="meshy-btn-label">Other Formats</span><span class="meshy-chevron">▼</span>';
            }

            // Menu
            if (menuEl) buildMenu();
        }

        function buildMenu() {
            if (!menuEl) return;
            menuEl.innerHTML = '';

            const formats = Array.from(captured.keys());

            // Section: captured
            if (formats.length) {
                const h = document.createElement('div');
                h.className = 'meshy-menu-section';
                h.textContent = 'Captured';
                menuEl.appendChild(h);
                formats.forEach(f => {
                    const info = FORMAT_INFO[f] || { label: f.toUpperCase(), color: '#888' };
                    const item = document.createElement('div');
                    item.className = 'meshy-menu-item' + (f === activeFormat ? ' is-active' : '');
                    item.innerHTML = `
                        <span class="meshy-menu-dot" style="background:${info.color}"></span>
                        <div class="meshy-menu-text">
                            <div class="meshy-menu-title">${info.label}</div>
                            <div class="meshy-menu-desc">${(captured.get(f).size / 1024).toFixed(0)} KB · via ${captured.get(f).src}</div>
                        </div>
                    `;
                    item.onclick = (e) => {
                        e.stopPropagation();
                        activeFormat = f;
                        updateUI();
                        toggleMenu(false);
                        const blob = captured.get(f).blob;
                        unduh(blob, getBaseName() + '.' + f);
                        toast(info.label + ' downloaded');
                    };
                    menuEl.appendChild(item);
                });
            }

            // Section: convert from GLB
            if (captured.has('glb')) {
                const h = document.createElement('div');
                h.className = 'meshy-menu-section';
                h.textContent = 'Convert from GLB';
                menuEl.appendChild(h);

                const conv = [
                    { key: 'obj', title: 'OBJ + Textures', desc: 'OBJ + MTL + image files (ZIP)', fn: convertToOBJ, color: '#ff8800' },
                    { key: 'stl', title: 'STL', desc: 'Binary STL (no texture)', fn: convertToSTL, color: '#9b59b6' },
                    { key: 'ply', title: 'PLY', desc: 'Binary PLY (no texture)', fn: convertToPLY, color: '#1abc9c' }
                ];
                conv.forEach(c => {
                    const item = document.createElement('div');
                    item.className = 'meshy-menu-item';
                    item.innerHTML = `
                        <span class="meshy-menu-dot" style="background:${c.color}"></span>
                        <div class="meshy-menu-text">
                            <div class="meshy-menu-title">${c.title}</div>
                            <div class="meshy-menu-desc">${c.desc}</div>
                        </div>
                    `;
                    item.onclick = (e) => {
                        e.stopPropagation();
                        toggleMenu(false);
                        c.fn();
                    };
                    menuEl.appendChild(item);
                });
            }

            if (!formats.length && !captured.has('glb')) {
                const empty = document.createElement('div');
                empty.className = 'meshy-menu-empty';
                empty.textContent = 'No model captured yet';
                menuEl.appendChild(empty);
            }
        }

        function toggleMenu(show) {
            if (!menuEl) return;
            const open = show === undefined ? menuEl.style.display !== 'block' : show;
            menuEl.style.display = open ? 'block' : 'none';
            const chev = formatBtnEl.querySelector('.meshy-chevron');
            if (chev) chev.classList.toggle('open', open);
        }

        function addUI() {
            if (containerEl) return;
            if (!document.querySelector('canvas')) { setTimeout(addUI, 1000); return; }

            if (!document.getElementById('meshy-style')) {
                const st = document.createElement('style');
                st.id = 'meshy-style';
                st.textContent = `
                    @keyframes meshyFadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
                    .meshy-container {
                        position: fixed; bottom: 24px; right: 24px; z-index: 999999;
                        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
                        display: flex; flex-direction: column; gap: 8px; align-items: stretch;
                        width: 256px;
                    }
                    .meshy-card {
                        background: linear-gradient(180deg, rgba(255,255,255,0.05), rgba(255,255,255,0) 40%), rgba(17,24,39,0.82);
                        border: 1px solid rgba(255,255,255,0.10);
                        border-radius: 14px;
                        padding: 10px 12px;
                        backdrop-filter: blur(16px) saturate(170%);
                        -webkit-backdrop-filter: blur(16px) saturate(170%);
                        box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 14px 36px rgba(0,0,0,0.45);
                        color: #e5e7eb;
                    }
                    .meshy-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px; }
                    .meshy-title { font-size: 11px; text-transform: uppercase; letter-spacing: 0.09em; color: #34d399; font-weight: 700; }
                    .meshy-status { font-size: 10px; color: #9ca3af; }
                    .meshy-file { font-size: 11px; color: #cbd5e1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; margin-bottom: 6px; }
                    .meshy-badges { display: flex; flex-wrap: wrap; gap: 4px; min-height: 0; }
                    .meshy-badge { font-size: 9px; font-weight: 600; padding: 2px 6px; border-radius: 999px; border: 1px solid transparent; letter-spacing: 0.03em; }
                    .meshy-btn {
                        width: 100%; padding: 11px 14px; border: 1px solid rgba(255,255,255,0.10);
                        border-radius: 12px; font-weight: 600; font-size: 13px; color: #fff;
                        background: rgba(255,255,255,0.06); cursor: default;
                        transition: background 0.15s, transform 0.08s, border-color 0.15s;
                        font-family: inherit; display: flex; align-items: center; justify-content: space-between; gap: 10px;
                        text-align: left;
                    }
                    .meshy-btn:not(:disabled):hover { transform: translateY(-1px); border-color: rgba(255,255,255,0.22); filter: brightness(1.06); }
                    .meshy-btn:not(:disabled):active { transform: translateY(0) scale(0.99); }
                    .meshy-btn-label { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                    .meshy-btn-sub { font-size: 10px; font-weight: 500; opacity: 0.8; flex: 0 0 auto; }
                    .meshy-chevron { transition: transform 0.2s; font-size: 11px; opacity: 0.85; flex: 0 0 auto; }
                    .meshy-chevron.open { transform: rotate(180deg); }
                    .meshy-wrapper { position: relative; }
                    .meshy-menu {
                        display: none; position: absolute; bottom: calc(100% + 8px); right: 0;
                        width: 100%; background: linear-gradient(180deg, rgba(255,255,255,0.04), rgba(255,255,255,0) 40%), rgba(17,24,39,0.96);
                        border: 1px solid rgba(255,255,255,0.10); border-radius: 14px;
                        box-shadow: 0 20px 48px rgba(0,0,0,0.60); overflow: hidden;
                        animation: meshyFadeIn 0.15s ease-out; backdrop-filter: blur(18px);
                    }
                    .meshy-menu-section { padding: 8px 12px 4px; font-size: 9px; text-transform: uppercase; letter-spacing: 0.09em; color: #9ca3af; font-weight: 700; }
                    .meshy-menu-item {
                        padding: 10px 12px; cursor: pointer; display: flex; align-items: center; gap: 10px;
                        transition: background 0.12s; border-top: 1px solid rgba(255,255,255,0.04);
                    }
                    .meshy-menu-item:hover { background: rgba(255,255,255,0.06); }
                    .meshy-menu-item.is-active { background: rgba(52,211,153,0.10); }
                    .meshy-menu-dot { width: 8px; height: 8px; border-radius: 50%; flex: 0 0 auto; box-shadow: 0 0 8px currentColor; }
                    .meshy-menu-text { min-width: 0; }
                    .meshy-menu-title { font-size: 12px; font-weight: 600; color: #fff; }
                    .meshy-menu-desc { font-size: 10px; color: #9ca3af; margin-top: 1px; }
                    .meshy-menu-empty { padding: 14px 12px; font-size: 12px; color: #9ca3af; text-align: center; }
                    .meshy-toast {
                        position: fixed; bottom: 24px; left: 50%; transform: translate(-50%, 8px);
                        z-index: 1000000; padding: 9px 14px; border-radius: 10px; font-size: 12px;
                        color: #e5e7eb; background: rgba(17,24,39,0.92); border: 1px solid rgba(255,255,255,0.10);
                        box-shadow: 0 10px 30px rgba(0,0,0,0.45); opacity: 0;
                        transition: opacity 0.18s, transform 0.18s; pointer-events: none;
                    }
                    .meshy-toast.is-visible { opacity: 1; transform: translate(-50%, 0); }
                `;
                document.head.appendChild(st);
            }

            containerEl = document.createElement('div');
            containerEl.className = 'meshy-container';

            // Header card
            const card = document.createElement('div');
            card.className = 'meshy-card';
            const head = document.createElement('div');
            head.className = 'meshy-head';
            const title = document.createElement('span');
            title.className = 'meshy-title';
            title.textContent = 'Meshy Capture';
            statusEl = document.createElement('span');
            statusEl.className = 'meshy-status';
            statusEl.textContent = 'idle';
            head.append(title, statusEl);
            fileEl = document.createElement('div');
            fileEl.className = 'meshy-file';
            fileEl.textContent = '—';
            badgesEl = document.createElement('div');
            badgesEl.className = 'meshy-badges';
            card.append(head, fileEl, badgesEl);

            // Download button
            downloadBtnEl = document.createElement('button');
            downloadBtnEl.className = 'meshy-btn';
            downloadBtnEl.innerHTML = '<span class="meshy-btn-label">⏳ Waiting for model…</span>';
            downloadBtnEl.disabled = true;
            downloadBtnEl.onclick = () => {
                if (!activeFormat || !captured.has(activeFormat)) return;
                const c = captured.get(activeFormat);
                unduh(c.blob, getBaseName() + '.' + activeFormat);
                toast((FORMAT_INFO[activeFormat] || { label: activeFormat.toUpperCase() }).label + ' downloaded');
                log('DOWNLOAD', '💾 ' + activeFormat + ' manual');
            };

            // Format wrapper
            const formatWrapper = document.createElement('div');
            formatWrapper.className = 'meshy-wrapper';
            menuEl = document.createElement('div');
            menuEl.className = 'meshy-menu';

            formatBtnEl = document.createElement('button');
            formatBtnEl.className = 'meshy-btn';
            formatBtnEl.innerHTML = '<span class="meshy-btn-label">Other Formats</span><span class="meshy-chevron">▼</span>';
            formatBtnEl.disabled = true;
            formatBtnEl.onclick = (e) => {
                e.stopPropagation();
                if (formatBtnEl.disabled) return;
                toggleMenu();
            };

            formatWrapper.append(menuEl, formatBtnEl);
            containerEl.append(card, downloadBtnEl, formatWrapper);
            document.body.appendChild(containerEl);
            document.addEventListener('click', () => toggleMenu(false));

            log('UI', 'Buttons ready');
            updateUI();
        }

        setTimeout(addUI, 2000);
    }
})();
