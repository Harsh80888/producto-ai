// ==========================================================================
// PRODUCTO AI — GEMINI LIVE (Charon Male Voice) + SINGLE-TURN OFFLINE MIC
// True full-duplex BidiGenerateContent WebSocket on Android + auto-fallback
// ==========================================================================

(function() {
    'use strict';

    let liveOpen = false;
    let isMuted = false;
    let ccEnabled = true;
    let usingNativeLive = false;
    let activeAudio = null;
    let fallbackTurnActive = false;

    const LIVE_TOOL_DECLARATIONS = [
        { name: 'add_task', description: 'Add a task to today\'s planner with optional reminder alarm.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, category: { type: 'STRING' }, start_hour: { type: 'NUMBER' }, start_minute: { type: 'NUMBER' }, duration_minutes: { type: 'NUMBER' } }, required: ['title'] } },
        { name: 'delete_task', description: 'Delete a task by title keyword.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' } }, required: ['title'] } },
        { name: 'set_recall_reminder', description: 'Schedule Producto AI to call the user back at a given relative minutes or clock time.', parameters: { type: 'OBJECT', properties: { message: { type: 'STRING' }, in_minutes: { type: 'NUMBER' }, hour: { type: 'NUMBER' }, minute: { type: 'NUMBER' } }, required: ['message'] } },
        { name: 'save_memory', description: 'Remember a personal preference, habit, or fact about the user for future sessions.', parameters: { type: 'OBJECT', properties: { fact: { type: 'STRING' } }, required: ['fact'] } },
        { name: 'add_weekly_goal', description: 'Add a weekly target goal.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, target_hours: { type: 'NUMBER' } }, required: ['title'] } },
        { name: 'declare_break_day', description: 'Mark today as a declared Break Day.', parameters: { type: 'OBJECT', properties: { reason: { type: 'STRING' } } } },
        { name: 'open_health', description: 'Navigate to the Health section.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'show_todo', description: 'Display today\'s animated to-do / plan list.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_alarms', description: 'Open alarms and recall reminders dialog.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_sleep', description: 'Open sleep and powernaps dialog.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'rescue_day', description: 'Shift unfinished overdue tasks into remaining free slots today.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'disconnect_live', description: 'End the live call and return to offline mode.', parameters: { type: 'OBJECT', properties: {} } }
    ];

    function getApiKey() {
        try {
            if (window.ProductoBrain && window.ProductoBrain.getGeminiApiKey) return window.ProductoBrain.getGeminiApiKey() || '';
            return localStorage.getItem('chronocoach_gemini_key') || '';
        } catch (e) { return ''; }
    }

    function setOverlayState(stateCls, label, modeTag) {
        const ov = document.getElementById('liveOverlay');
        const st = document.getElementById('liveStateText');
        const mt = document.getElementById('liveModeTag');
        if (ov) {
            ov.classList.remove('speaking', 'muted');
            if (stateCls === 'speaking') ov.classList.add('speaking');
            if (stateCls === 'muted') ov.classList.add('muted');
        }
        if (st && label) st.textContent = label;
        if (mt && modeTag) mt.textContent = modeTag;
    }

    function showLiveToast(msg) {
        const el = document.getElementById('liveActionToast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('show');
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('show'), 2600);
    }

    function buildSetupJson(reason) {
        const sysPrompt = (window.ProductoCore ? window.ProductoCore.buildPersonalizationPrompt() : 'You are Producto AI, a friendly assistant.')
            + (reason ? `\n\nCALL CONTEXT / REASON: ${reason}. Greet the user first warmly about this!` : '');
        return JSON.stringify({
            setup: {
                model: 'models/gemini-live-1',
                generation_config: {
                    response_modalities: ['AUDIO'],
                    speech_config: {
                        voice_config: { prebuilt_voice_config: { voice_name: 'Charon' } }
                    }
                },
                system_instruction: { parts: [{ text: sysPrompt }] },
                tools: [{ function_declarations: LIVE_TOOL_DECLARATIONS }]
            }
        });
    }

    function executeToolCall(name, args) {
        const core = window.ProductoCore;
        if (!core) return { ok: false, error: 'core_unavailable' };
        args = args || {};
        try {
            switch (name) {
                case 'add_task': {
                    const h = Number(args.start_hour);
                    const m = Number(args.start_minute || 0);
                    const startMin = isNaN(h) ? ((new Date().getHours() + 1) % 24) * 60 : (h * 60 + m);
                    const t = core.addTaskQuick({
                        title: args.title || 'Planned Task',
                        category: args.category || 'other',
                        startMin,
                        durationMins: Number(args.duration_minutes) || 60,
                        reminder: true
                    });
                    showLiveToast(`Added: ${t.title} ✓`);
                    return { ok: true, task: t.title, time: t.timeDisplayStr };
                }
                case 'delete_task': {
                    const target = (args.title || '').toLowerCase();
                    const found = core.getTasks().find(x => (x.title || '').toLowerCase().includes(target));
                    if (found) {
                        core.deleteTaskById(found.id);
                        showLiveToast(`Removed: ${found.title}`);
                        return { ok: true, deleted: found.title };
                    }
                    return { ok: false, message: 'Task not found' };
                }
                case 'set_recall_reminder': {
                    let epoch = Date.now() + 15 * 60000;
                    if (args.in_minutes) {
                        epoch = Date.now() + Math.max(1, Number(args.in_minutes)) * 60000;
                    } else if (typeof args.hour === 'number') {
                        const d = new Date(); d.setHours(args.hour % 24, Number(args.minute || 0), 0, 0);
                        if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                        epoch = d.getTime();
                    }
                    const item = core.addRecallReminder(args.message || 'Check-in', epoch);
                    showLiveToast(`Recall set: ${item.label} ✓`);
                    return { ok: true, reminder: item.text, at: item.label };
                }
                case 'save_memory': {
                    core.addMemory(args.fact);
                    showLiveToast('Remembered ✓');
                    return { ok: true, saved: args.fact };
                }
                case 'add_weekly_goal': {
                    const list = core.getWeeklyGoals();
                    list.push({ id: 'wg_' + Date.now(), title: args.title, targetHours: Number(args.target_hours) || 5, doneHours: 0 });
                    core.saveWeeklyGoals(list);
                    showLiveToast(`Weekly Goal added ✓`);
                    return { ok: true, goal: args.title };
                }
                case 'declare_break_day': {
                    core.declareBreakDay(args.reason || 'Recovery');
                    showLiveToast('Break Day set ✓');
                    return { ok: true };
                }
                case 'open_health': {
                    close();
                    setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html'; }, 250);
                    return { ok: true, navigating: 'health' };
                }
                case 'show_todo': {
                    close();
                    core.openPlanDrawer();
                    core.openTodoDialog();
                    return { ok: true };
                }
                case 'open_alarms': {
                    close();
                    core.openAlarmsDialog();
                    return { ok: true };
                }
                case 'open_sleep': {
                    close();
                    core.openSleepDialog();
                    return { ok: true };
                }
                case 'rescue_day': {
                    const msg = core.rescueMyDay();
                    showLiveToast('Day rescued ✓');
                    return { ok: true, summary: msg };
                }
                case 'disconnect_live': {
                    setTimeout(close, 450);
                    return { ok: true };
                }
                default:
                    return { ok: false, error: 'unknown_tool' };
            }
        } catch (e) {
            return { ok: false, error: String(e) };
        }
    }

    // Native callbacks invoked by GeminiLiveClient.java
    window.__onGeminiLiveState = (state, label) => {
        if (!liveOpen) return;
        setOverlayState(state, label, state === 'connected' ? 'Gemini Live · Charon' : undefined);
    };

    window.__onGeminiLiveCaption = (role, text) => {
        if (!liveOpen || !ccEnabled) return;
        const cap = document.getElementById('liveCaptionText');
        if (cap && text) cap.textContent = (role === 'user' ? 'You: ' : '') + text;
    };

    window.__onGeminiLiveLevel = (micRms, aiRms, stateOverride) => {
        if (!liveOpen) return;
        const lvl = Math.max(micRms || 0, aiRms || 0);
        const core = document.getElementById('orbCore');
        const r3 = document.getElementById('orbRing3');
        if (core) core.style.transform = `scale(${(1 + lvl * 0.34).toFixed(3)})`;
        if (r3) r3.style.transform = `scale(${(1 + lvl * 0.48).toFixed(3)})`;
        if (stateOverride === 'speaking') setOverlayState('speaking', 'Charon speaking...');
    };

    window.__onGeminiLiveToolCall = (id, name, argsJson) => {
        let args = {};
        try { args = JSON.parse(argsJson || '{}'); } catch (e) {}
        const result = executeToolCall(name, args);
        if (window.NativeBridge && window.NativeBridge.sendLiveToolResponse) {
            window.NativeBridge.sendLiveToolResponse(id, name, JSON.stringify(result));
        }
    };

    window.__onGeminiLiveError = (msg) => {
        if (!liveOpen) return;
        usingNativeLive = false;
        showLiveToast('Switching to fallback voice...');
        startFallbackTurnLoop(msg);
    };

    // Fallback: Turn-by-Turn Male Voice (Gemini TTS Charon + Device Male TTS)
    function startFallbackTurnLoop(reason) {
        fallbackTurnActive = true;
        setOverlayState('listening', 'Fallback Voice · Tap orb to talk', 'Turn-by-Turn · Offline Safe');
        const cap = document.getElementById('liveCaptionText');
        if (cap && reason) cap.textContent = reason;
    }

    function open(reason) {
        const key = getApiKey();
        liveOpen = true;
        isMuted = false;
        const ov = document.getElementById('liveOverlay');
        if (ov) ov.classList.add('open');
        const muteBtn = document.getElementById('liveMuteBtn');
        if (muteBtn) { muteBtn.classList.remove('active'); muteBtn.innerHTML = '<i class="fa-solid fa-microphone"></i>'; }

        if (!key) {
            startFallbackTurnLoop('Add your Gemini API Key in Settings for full real-time Charon Live.');
            return;
        }

        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            usingNativeLive = true;
            setOverlayState('connecting', 'Connecting to Charon...', 'Gemini Live WebSocket');
            window.NativeBridge.startGeminiLive(key, buildSetupJson(reason));
        } else {
            startFallbackTurnLoop('Web preview uses Turn-by-Turn mode — full WebSocket Live runs in the Android APK!');
        }
    }

    function close() {
        liveOpen = false;
        fallbackTurnActive = false;
        stopSpeaking();
        if (usingNativeLive && window.NativeBridge && window.NativeBridge.stopGeminiLive) {
            window.NativeBridge.stopGeminiLive();
            usingNativeLive = false;
        }
        const ov = document.getElementById('liveOverlay');
        if (ov) ov.classList.remove('open');
        if (window.ProductoCore && window.ProductoCore.renderAll) window.ProductoCore.renderAll();
    }

    // --- Single-Turn Voice Mic (stays offline unless you say "connect live") ---
    function listenSingleTurn() {
        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            window.__onProductoVoiceResult = (txt, isFinal) => {
                if (isFinal && txt && txt.trim()) {
                    if (fallbackTurnActive && liveOpen) {
                        const out = window.ProductoCore ? window.ProductoCore.handleUserInput(txt.trim(), true) : null;
                        return out;
                    }
                    if (window.ProductoCore) window.ProductoCore.handleUserInput(txt.trim(), true);
                }
            };
            window.__onProductoVoiceError = (msg) => { if (window.ProductoCore) window.ProductoCore.toast(msg || 'Try speaking again'); };
            window.NativeBridge.startVoiceListening();
            if (window.ProductoCore) window.ProductoCore.toast('🎤 Listening...');
            return;
        }

        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            if (window.ProductoCore) window.ProductoCore.toast('Voice mic works on Android & Chrome!');
            return;
        }
        try {
            const sr = new SR();
            sr.lang = 'en-US';
            sr.interimResults = false;
            sr.onresult = (ev) => {
                const txt = ev.results && ev.results[0] && ev.results[0][0] ? ev.results[0][0].transcript : '';
                if (txt && window.ProductoCore) window.ProductoCore.handleUserInput(txt, true);
            };
            sr.start();
            if (window.ProductoCore) window.ProductoCore.toast('🎤 Listening...');
        } catch (e) {}
    }

    // --- Male Voice Speech Synthesis (Charon via Gemini TTS -> Deep Male Fallback) ---
    function pcmToWav(b64, rate) {
        const bin = atob(b64);
        const len = bin.length;
        const buf = new ArrayBuffer(44 + len);
        const view = new DataView(buf);
        const ws = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
        ws(0, 'RIFF'); view.setUint32(4, 36 + len, true); ws(8, 'WAVE'); ws(12, 'fmt ');
        view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
        view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
        view.setUint16(32, 2, true); view.setUint16(34, 16, true);
        ws(36, 'data'); view.setUint32(40, len, true);
        const out = new Uint8Array(buf, 44);
        for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
        let s = '';
        const arr = new Uint8Array(buf);
        for (let i = 0; i < arr.length; i += 0x8000) s += String.fromCharCode.apply(null, arr.subarray(i, i + 0x8000));
        return 'data:audio/wav;base64,' + btoa(s);
    }

    function speak(mdText) {
        const clean = String(mdText || '').replace(/\[\[PRODUCTO_PLAN_CARD\]\]/g, '').replace(/<[^>]+>/g, ' ').replace(/[*#`_~]/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
        if (!clean) return;
        stopSpeaking();
        const brain = window.ProductoBrain;
        if (brain && brain.synthesizeMaleVoiceWithGemini && getApiKey()) {
            brain.synthesizeMaleVoiceWithGemini(clean).then(res => {
                if (res && res.data) {
                    const mime = String(res.mimeType || 'audio/wav').toLowerCase();
                    const src = (mime.includes('l16') || mime.includes('pcm'))
                        ? pcmToWav(res.data, parseInt((mime.match(/rate=(\d+)/) || [0, 24000])[1], 10))
                        : `data:${res.mimeType};base64,${res.data}`;
                    activeAudio = new Audio(src);
                    activeAudio.play().catch(() => speakDeviceMale(clean));
                } else speakDeviceMale(clean);
            }).catch(() => speakDeviceMale(clean));
            return;
        }
        speakDeviceMale(clean);
    }

    function speakDeviceMale(clean) {
        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            window.NativeBridge.speakText(clean);
            return;
        }
        try {
            if ('speechSynthesis' in window) {
                window.speechSynthesis.cancel();
                const u = new SpeechSynthesisUtterance(clean);
                u.pitch = 0.88;
                window.speechSynthesis.speak(u);
            }
        } catch (e) {}
    }

    function stopSpeaking() {
        if (activeAudio) { try { activeAudio.pause(); } catch (e) {} activeAudio = null; }
        if (window.NativeBridge && window.NativeBridge.stopSpeaking) window.NativeBridge.stopSpeaking();
        try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {}
    }

    // Wire Live overlay buttons on ready
    function wireLiveControls() {
        const end = document.getElementById('liveEndBtn');
        const type = document.getElementById('liveTypeBtn');
        const mute = document.getElementById('liveMuteBtn');
        const cc = document.getElementById('liveCcBtn');
        const orb = document.getElementById('liveOrbStage');

        if (end) end.onclick = close;
        if (type) type.onclick = close;
        if (cc) cc.onclick = () => {
            ccEnabled = !ccEnabled;
            cc.classList.toggle('active', ccEnabled);
            const cap = document.getElementById('liveCaptionText');
            if (cap) cap.style.visibility = ccEnabled ? 'visible' : 'hidden';
        };
        if (mute) mute.onclick = () => {
            isMuted = !isMuted;
            mute.classList.toggle('active', isMuted);
            mute.innerHTML = isMuted ? '<i class="fa-solid fa-microphone-slash"></i>' : '<i class="fa-solid fa-microphone"></i>';
            if (usingNativeLive && window.NativeBridge && window.NativeBridge.setLiveMuted) {
                window.NativeBridge.setLiveMuted(isMuted);
            }
            setOverlayState(isMuted ? 'muted' : 'listening', isMuted ? 'Microphone muted' : 'Listening...');
        };
        if (orb) orb.onclick = () => {
            if (fallbackTurnActive) listenSingleTurn();
        };
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wireLiveControls);
    else wireLiveControls();

    window.ProductoLive = { open, close, listenSingleTurn, speak, stopSpeaking };
})();
