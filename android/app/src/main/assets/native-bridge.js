// ==========================================================================
// PRODUCTO AI — NATIVE ANDROID BRIDGE
// Gemini Live WebSocket · Calling Escalation · 100-Step Alarm · Voice/TTS
// ==========================================================================

const NativeBridge = {
    isAvailable: () => typeof window.AndroidBridge !== 'undefined',

    vibrate: (ms = 40) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.vibrate) window.AndroidBridge.vibrate(ms);
            else if (navigator.vibrate) navigator.vibrate(ms);
        } catch (e) {}
    },

    showToast: (msg) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.showToast) window.AndroidBridge.showToast(String(msg || ''));
            else console.log('[Producto AI]:', msg);
        } catch (e) {}
    },

    getStepCount: () => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.getStepCount) return window.AndroidBridge.getStepCount();
        } catch (e) {}
        return 0;
    },

    resetStepCount: () => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.resetStepCount) window.AndroidBridge.resetStepCount();
        } catch (e) {}
    },

    saveGeminiKeyNative: (key) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.saveGeminiKeyNative) window.AndroidBridge.saveGeminiKeyNative(String(key || ''));
        } catch (e) {}
    },
    drainPendingCallActions: () => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.drainPendingCallActions) {
                const raw = window.AndroidBridge.drainPendingCallActions();
                return JSON.parse(raw || '[]');
            }
        } catch (e) {}
        return [];
    },

    httpPostJson: (url, jsonBody, apiKey) => {
        return new Promise((resolve, reject) => {
            if (!window.AndroidBridge || !window.AndroidBridge.httpPostJson) {
                reject(new Error('Native HTTP unavailable'));
                return;
            }
            window.__nativeHttpCbs = window.__nativeHttpCbs || {};
            window.__onNativeHttpRes = (id, status, body, error) => {
                const cb = window.__nativeHttpCbs[id];
                if (cb) {
                    delete window.__nativeHttpCbs[id];
                    cb({ status, body, error });
                }
            };
            const reqId = 'req_' + Date.now() + '_' + Math.floor(Math.random() * 99999);
            window.__nativeHttpCbs[reqId] = resolve;
            try {
                window.AndroidBridge.httpPostJson(reqId, String(url), String(jsonBody || '{}'), String(apiKey || ''));
            } catch (e) {
                delete window.__nativeHttpCbs[reqId];
                reject(e);
            }
        });
    },

    // --- Gemini Live WebSocket ---
    startGeminiLive: (apiKey, setupJson) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.startGeminiLive) {
                window.AndroidBridge.startGeminiLive(String(apiKey || ''), String(setupJson || ''));
                return true;
            }
        } catch (e) {}
        return false;
    },
    stopGeminiLive: () => {
        try { if (window.AndroidBridge && window.AndroidBridge.stopGeminiLive) window.AndroidBridge.stopGeminiLive(); } catch (e) {}
    },
    setLiveMuted: (muted) => {
        try { if (window.AndroidBridge && window.AndroidBridge.setLiveMuted) window.AndroidBridge.setLiveMuted(!!muted); } catch (e) {}
    },
    sendLiveTextPrompt: (text) => {
        try { if (window.AndroidBridge && window.AndroidBridge.sendLiveTextPrompt) window.AndroidBridge.sendLiveTextPrompt(String(text || '')); } catch (e) {}
    },
    sendLiveToolResponse: (callId, name, resultJson) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.sendLiveToolResponse) {
                window.AndroidBridge.sendLiveToolResponse(String(callId || ''), String(name || ''), String(resultJson || '{}'));
            }
        } catch (e) {}
    },

    // --- Alarms, Recall Reminders & Producto AI Calling ---
    scheduleAlarm: (taskId, title, timeStr, epochMillis) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.scheduleAlarm) {
                window.AndroidBridge.scheduleAlarm(String(taskId), String(title), String(timeStr || ''), Number(epochMillis));
            }
        } catch (e) {}
    },
    cancelAlarm: (taskId) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.cancelAlarm) window.AndroidBridge.cancelAlarm(String(taskId));
        } catch (e) {}
    },
    stopAlarm: () => {
        try { if (window.AndroidBridge && window.AndroidBridge.stopAlarm) window.AndroidBridge.stopAlarm(); } catch (e) {}
    },
    triggerCallNow: (callId, title, reason, callType) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.triggerCallNow) {
                window.AndroidBridge.triggerCallNow(String(callId), String(title), String(reason), String(callType || 'checkin'));
                return true;
            }
        } catch (e) {}
        return false;
    },
    scheduleProductoCall: (callId, title, reason, callType, epochMillis) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.scheduleProductoCall) {
                window.AndroidBridge.scheduleProductoCall(String(callId), String(title), String(reason), String(callType || 'recall'), Number(epochMillis));
                return true;
            }
        } catch (e) {}
        return false;
    },
    stopProductoCall: () => {
        try { if (window.AndroidBridge && window.AndroidBridge.stopProductoCall) window.AndroidBridge.stopProductoCall(); } catch (e) {}
    },
    setWakeupSchedule: (enabled, hour, minute) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.setWakeupSchedule) {
                window.AndroidBridge.setWakeupSchedule(!!enabled, Number(hour), Number(minute));
            }
        } catch (e) {}
    },
    setBedtimeSchedule: (enabled, startStr, endStr) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.setBedtimeSchedule) {
                window.AndroidBridge.setBedtimeSchedule(!!enabled, String(startStr || '22:30'), String(endStr || '06:30'));
            }
        } catch (e) {}
    },
    openMorningAlarmTest: () => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.openMorningAlarmTest) window.AndroidBridge.openMorningAlarmTest();
        } catch (e) {}
    },

    // --- Widget Sync ---
    updateWidgetData: (nextTask, meta, healthStatus) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.updateWidgetData) {
                window.AndroidBridge.updateWidgetData(String(nextTask || ''), String(meta || ''), String(healthStatus || 'PENDING'));
            }
        } catch (e) {}
    },

    // --- Voice STT / TTS ---
    startVoiceListening: () => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.startVoiceListening) {
                return !!window.AndroidBridge.startVoiceListening();
            }
        } catch (e) {}
        return false;
    },
    stopVoiceListening: () => {
        try { if (window.AndroidBridge && window.AndroidBridge.stopVoiceListening) window.AndroidBridge.stopVoiceListening(); } catch (e) {}
    },
    speakText: (text) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.speakText) {
                window.AndroidBridge.speakText(String(text || ''));
                return true;
            }
        } catch (e) {}
        return false;
    },
    stopSpeaking: () => {
        try { if (window.AndroidBridge && window.AndroidBridge.stopSpeaking) window.AndroidBridge.stopSpeaking(); } catch (e) {}
    },
    listEnglishVoices: () => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.listEnglishVoices) {
                return JSON.parse(window.AndroidBridge.listEnglishVoices() || '[]');
            }
        } catch (e) {}
        return [];
    },
    setPreferredVoice: (voiceName, pitch) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.setPreferredVoice) {
                window.AndroidBridge.setPreferredVoice(String(voiceName || ''), Number(pitch || 0.84));
            }
        } catch (e) {}
    },
    setVoiceLanguage: (langTag) => {
        try {
            if (window.AndroidBridge && window.AndroidBridge.setVoiceLanguage) {
                window.AndroidBridge.setVoiceLanguage(String(langTag || 'en-IN'));
            }
        } catch (e) {}
    }
};

window.NativeBridge = NativeBridge;
