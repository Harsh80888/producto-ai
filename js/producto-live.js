// ==========================================================================
// PRODUCTO AI — WAVY VISUALIZER · "PRODUCTO" WAKE WORD · LIVE · UNIFIED VOICE
// - One common instant male voice (<0.3s, strict collision lock!)
// - Multi-layer blurred blue/purple sine waves on #waveCanvas
// - Quiet wake-word listener for "Producto" on app open (zero beep!)
// - Gemini Live connects ONLY when user says "live" (or clicks Live in Menu)
// ==========================================================================

(function() {
    'use strict';

    let mode = 'idle'; // idle | listening | live
    let speechSeq = 0; // Strict anti-collision lock: only newest token speaks!
    let liveRms = 0;
    let phase = 0;
    let rafId = null;
    let usingNativeLive = false;
    let webRec = null;

    // --- 1. BOTTOM VERTICAL-LINE BLUE/PURPLE AUDIO VISUALIZER ---
    function startWaveLoop() {
        const canvas = document.getElementById('waveCanvas');
        if (!canvas || rafId) return;
        const ctx = canvas.getContext('2d');
        const BAR_COUNT = 19;

        function draw() {
            const w = canvas.width, h = canvas.height, mid = h / 2;
            ctx.clearRect(0, 0, w, h);

            const active = mode === 'listening' || mode === 'live';
            phase += active ? 0.18 : 0.05;

            const gap = w / BAR_COUNT;
            const barW = Math.max(5, gap * 0.48);

            const grad = ctx.createLinearGradient(0, 0, w, 0);
            grad.addColorStop(0, '#00e5ff');
            grad.addColorStop(0.45, '#6366f1');
            grad.addColorStop(1, '#a855f7');

            for (let i = 0; i < BAR_COUNT; i++) {
                const norm = i / (BAR_COUNT - 1);
                const arch = Math.sin(norm * Math.PI); // taller smoothly in center
                const wave = Math.abs(Math.sin(phase + i * 0.55));
                const secondary = Math.abs(Math.cos(phase * 0.7 - i * 0.35));
                const energy = active ? (0.28 + (wave * 0.52 + secondary * 0.28) * (0.65 + liveRms * 0.75)) : (0.12 + wave * 0.14);
                const barH = Math.max(7, Math.min(h - 6, h * energy * (0.42 + arch * 0.65)));

                const x = i * gap + (gap - barW) / 2;
                const y = mid - barH / 2;

                ctx.save();
                ctx.fillStyle = grad;
                ctx.globalAlpha = active ? 0.96 : 0.58;
                ctx.shadowColor = i < BAR_COUNT / 2 ? '#00e5ff' : '#a855f7';
                ctx.shadowBlur = active ? 10 : 0;
                ctx.beginPath();
                ctx.roundRect(x, y, barW, barH, barW / 2);
                ctx.fill();
                ctx.restore();
            }

            liveRms = active ? Math.max(0.48, liveRms * 0.93) : liveRms * 0.9;
            rafId = requestAnimationFrame(draw);
        }
        draw();
    }

    function setVisualMode(nextMode) {
        mode = nextMode;
        document.body.classList.remove('mic-active', 'live-active');
        const ic = document.getElementById('centerMicIcon');
        const hint = document.getElementById('voiceBarHint');
        if (nextMode === 'listening') {
            document.body.classList.add('mic-active');
            if (ic) ic.className = 'fa-solid fa-microphone-lines';
            if (hint) hint.textContent = 'Stop';
            liveRms = 0.72;
        } else if (nextMode === 'live') {
            document.body.classList.add('live-active');
            if (ic) ic.className = 'fa-solid fa-stop';
            if (hint) hint.textContent = 'Live';
            liveRms = 0.85;
        } else {
            if (ic) ic.className = 'fa-solid fa-microphone';
            if (hint) hint.textContent = 'Talk';
            liveRms = 0;
        }
    }

    // --- 2. ONE COMMON INSTANT MALE VOICE (<0.3s, ZERO COLLISION) ---
    function stopSpeaking() {
        speechSeq++;
        try { if (window.NativeBridge && window.NativeBridge.stopSpeaking) window.NativeBridge.stopSpeaking(); } catch (e) {}
        try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {}
    }

    function speakUnified(text) {
        const clean = String(text || '').replace(/[*#`_~]/g, '').replace(/\s+/g, ' ').trim().slice(0, 480);
        if (!clean) return;
        stopSpeaking(); // Immediately kill previous speech -> NEVER collides!
        const mySeq = speechSeq;

        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            window.NativeBridge.speakText(clean); // Uses single deep male Android voice (pitch 0.88f), starts < 0.3s!
            return;
        }
        try {
            if ('speechSynthesis' in window) {
                const u = new SpeechSynthesisUtterance(clean);
                u.pitch = 0.88;
                u.rate = 1.02;
                const voices = window.speechSynthesis.getVoices ? window.speechSynthesis.getVoices() : [];
                const male = voices.find(v => /en/i.test(v.lang) && /male|david|mark|daniel|george|ravi|rishi|james|alex/i.test(v.name));
                if (male) u.voice = male;
                u.onstart = () => { if (mySeq === speechSeq) liveRms = 0.5; };
                window.speechSynthesis.speak(u);
            }
        } catch (e) {}
    }

    // --- 3. GEMINI LIVE (On-Demand ONLY via "live" / Menu · Exact camelCase Bidi Schema!) ---
    function startLive(reason) {
        stopSpeaking();
        const key = (localStorage.getItem('chronocoach_gemini_key') || '').trim();
        if (!key) {
            if (window.ProductoCore) window.ProductoCore.setHeroText('Add Gemini API Key', 'Menu → Settings to connect Gemini Live');
            return;
        }
        setVisualMode('live');
        if (window.ProductoCore) {
            window.ProductoCore.setStatePill('Live · Connecting');
            window.ProductoCore.setHeroText('Connecting to Charon...', 'Say "stop live" anytime to end');
        }
        const decls = (window.ProductoCore && window.ProductoCore.TOOL_DECLARATIONS) ? window.ProductoCore.TOOL_DECLARATIONS : [];
        const setupObj = {
            setup: {
                model: 'models/gemini-live-1',
                generationConfig: {
                    responseModalities: ['AUDIO'],
                    speechConfig: {
                        voiceConfig: {
                            prebuiltVoiceConfig: { voiceName: 'Charon' }
                        }
                    },
                    thinkingConfig: { thinkingLevel: 'MINIMAL' }
                },
                systemInstruction: {
                    parts: [{
                        text: (window.ProductoCore ? window.ProductoCore.buildPersonalizationPrompt() : 'You are Producto AI.')
                            + (reason ? `\nContext: ${reason}` : '')
                            + '\nAlways call your tools when asked to add/schedule tasks, set recall reminders, save memories, add weekly goals, declare break day, or open sections.'
                    }]
                }
            }
        };
        if (decls.length > 0) {
            setupObj.setup.tools = [{ functionDeclarations: decls }];
        }
        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            usingNativeLive = true;
            window.NativeBridge.startGeminiLive(key, JSON.stringify(setupObj));
        } else {
            if (window.ProductoCore) window.ProductoCore.setHeroText('Live Ready (APK)', 'Full real-time WebSocket runs on Android');
        }
    }

    function stopLive() {
        if (usingNativeLive && window.NativeBridge && window.NativeBridge.stopGeminiLive) {
            window.NativeBridge.stopGeminiLive();
            usingNativeLive = false;
        }
        setVisualMode('idle');
        if (window.ProductoCore) {
            window.ProductoCore.setStatePill('Ready');
            window.ProductoCore.setHeroText('Tap Talk or open Menu', 'Say "live" for Gemini Live · "stop live" to end');
        }
    }

    // Native Live callbacks
    window.__onGeminiLiveState = (state, label) => {
        if (mode !== 'live') return;
        if (window.ProductoCore) {
            if (state === 'connected') window.ProductoCore.setStatePill('Live · Charon');
            window.ProductoCore.setHeroText(label || 'Live', 'Say "stop live" or tap Stop to end');
        }
        if (state === 'closed') stopLive();
    };
    window.__onGeminiLiveCaption = (role, txt) => {
        if (mode !== 'live' || !txt) return;
        if (role === 'user' && /\b(?:stop\s+live|end\s+live|disconnect\s+live|exit\s+live)\b/i.test(txt)) {
            stopLive();
            return;
        }
        if (window.ProductoCore) window.ProductoCore.setHeroText(txt.slice(0, 90), role === 'user' ? 'You' : 'Producto AI · Charon');
    };
    window.__onGeminiLiveLevel = (micRms, aiRms) => {
        liveRms = Math.max(liveRms, micRms || 0, aiRms || 0);
    };
    window.__onGeminiLiveToolCall = (id, name, argsJson) => {
        let args = {};
        try { args = JSON.parse(argsJson || '{}'); } catch (e) {}
        const result = (window.ProductoCore && window.ProductoCore.executeTool)
            ? window.ProductoCore.executeTool(name, args)
            : { ok: false };
        if (window.NativeBridge && window.NativeBridge.sendLiveToolResponse) {
            window.NativeBridge.sendLiveToolResponse(id, name, JSON.stringify(result));
        }
    };
    window.__onGeminiLiveError = (msg) => {
        usingNativeLive = false;
        setVisualMode('idle');
        if (window.ProductoCore) {
            window.ProductoCore.setStatePill('Live Error');
            window.ProductoCore.setHeroText('Live couldn\'t connect', String(msg || 'Check API key in Settings').slice(0, 120));
        }
    };

    // --- 4. SILENT MIC + "PRODUCTO" WAKE WORD ---
    function listenOnce() {
        stopSpeaking();
        setVisualMode('listening');
        if (window.ProductoCore) {
            window.ProductoCore.setStatePill('Listening...');
            window.ProductoCore.setHeroText('Listening...', 'Speak a command, question, or say "live"');
        }

        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            window.__onProductoVoiceResult = (txt, isFinal) => {
                if (txt) {
                    liveRms = 0.72;
                    if (window.ProductoCore) window.ProductoCore.setHeroText(`"${txt.slice(0, 68)}"`, isFinal ? 'Processing...' : 'Listening...');
                }
                if (isFinal) {
                    setVisualMode('idle');
                    if (txt && txt.trim()) {
                        const cleaned = txt.trim().replace(/^producto[,\s]*/i, '').trim() || txt.trim();
                        if (window.ProductoCore) window.ProductoCore.handleInput(cleaned);
                    } else {
                        if (window.ProductoCore) window.ProductoCore.setStatePill('Say "Producto"');
                    }
                }
            };
            window.__onProductoVoiceError = () => {
                setVisualMode('idle');
                if (window.ProductoCore) window.ProductoCore.setStatePill('Say "Producto"');
            };
            window.NativeBridge.startVoiceListening();
            return;
        }

        // Web fallback
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            setVisualMode('idle');
            if (window.ProductoCore) window.ProductoCore.setHeroText('Voice ready on Android & Chrome', 'Open Menu to type a command');
            return;
        }
        try {
            if (webRec) webRec.abort();
            webRec = new SR();
            webRec.lang = 'en-US';
            webRec.interimResults = true;
            webRec.onresult = (ev) => {
                let txt = '', fin = false;
                for (let i = ev.resultIndex; i < ev.results.length; i++) {
                    txt += ev.results[i][0].transcript;
                    if (ev.results[i].isFinal) fin = true;
                }
                liveRms = 0.68;
                if (fin && txt.trim()) {
                    setVisualMode('idle');
                    const cleaned = txt.trim().replace(/^producto[,\s]*/i, '').trim() || txt.trim();
                    if (window.ProductoCore) window.ProductoCore.handleInput(cleaned);
                }
            };
            webRec.onerror = () => setVisualMode('idle');
            webRec.onend = () => { if (mode === 'listening') setVisualMode('idle'); };
            webRec.start();
        } catch (e) { setVisualMode('idle'); }
    }

    function toggleMic() {
        if (mode === 'live') { stopLive(); return; }
        if (mode === 'listening') {
            if (window.NativeBridge && window.NativeBridge.stopVoiceListening) window.NativeBridge.stopVoiceListening();
            setVisualMode('idle');
            if (window.ProductoCore) window.ProductoCore.setStatePill('Say "Producto"');
            return;
        }
        listenOnce();
    }

    // Optional Wake-Word Listener (OFF by default to prevent Android SpeechRecognizer looping & mic conflicts!)
    function isWakeEnabled() {
        try { return localStorage.getItem('producto_ai_wake_enabled') === 'true'; } catch (e) { return false; }
    }

    function startWakeWordListener() {
        if (!isWakeEnabled()) return;
        if (!window.NativeBridge || !window.NativeBridge.isAvailable || !window.NativeBridge.isAvailable()) return;
        if (mode !== 'idle') return;
        window.__onProductoVoiceResult = (txt, isFinal) => {
            if (mode !== 'idle' || !isWakeEnabled() || !txt) return;
            if (/\bproducto\b/i.test(txt)) {
                const after = txt.replace(/.*?\bproducto\b[,\s]*/i, '').trim();
                if (isFinal && after.length > 2) {
                    if (window.ProductoCore) window.ProductoCore.handleInput(after);
                } else {
                    listenOnce();
                }
                return;
            }
            if (isFinal) setTimeout(() => { if (mode === 'idle' && isWakeEnabled()) startWakeWordListener(); }, 900);
        };
        window.__onProductoVoiceError = () => {
            if (mode === 'idle' && isWakeEnabled()) setTimeout(startWakeWordListener, 2500);
        };
        window.NativeBridge.startVoiceListening();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            startWaveLoop();
            if (isWakeEnabled()) setTimeout(startWakeWordListener, 1200);
        });
    } else {
        startWaveLoop();
        if (isWakeEnabled()) setTimeout(startWakeWordListener, 1200);
    }

    window.ProductoLive = { startLive, stopLive, toggleMic, listenOnce, speakUnified, stopSpeaking, setVisualMode, startWakeWordListener };
})();
