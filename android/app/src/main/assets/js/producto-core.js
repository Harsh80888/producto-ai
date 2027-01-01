// ==========================================================================
// PRODUCTO AI — SINGLE DASHBOARD CORE ENGINE
// Offline = In-App Actions ONLY · Non-Live Talking = Cloud Gemini ONLY
// One Common Instant Male Voice (<0.3s, Zero Collision)
// Translucent Animated Menu · Weekly Goals Sync · Recall Reminders
// ==========================================================================

(function() {
    'use strict';

    const KEYS = {
        TASKS_PREFIX: 'productometer_planner_tasks_',
        LEGACY_TASKS: 'productometer_chrono_planner_list',
        WEEKLY_GOALS: 'productometer_weekly_goals_v1',
        BREAK_DAYS: 'productometer_break_days_v1',
        POWERNAPS: 'productometer_powernaps_v1',
        ACTIVE_NAP: 'productometer_v2_active_nap',
        SLEEP_LOG: 'productometer_sleep_hours_log_v1',
        BEDTIME_START: 'productometer_bedtime_start',
        BEDTIME_END: 'productometer_bedtime_end',
        TARGET_SLEEP: 'productometer_target_sleep_minutes',
        STEPS_TODAY: 'productometer_steps_today',
        WARMUP_CARDIO: 'productometer_daily_warmup_cardio',
        HEALTH_PROFILE: 'productometer_health_profile',
        RECALLS: 'producto_ai_recall_reminders_v1',
        PROFILE: 'producto_ai_personalization_v1',
        ENERGY: 'producto_ai_energy_checkin_v1'
    };

    const HEALTH_MIN_MINS = 15;
    const HEALTH_MIN_STEPS = 3000;

    let currentUndo = null;
    let receiptTimer = null;
    let webCallTimer1 = null;
    let webCallTimer2 = null;

    function getTodayKey() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function esc(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function readJSON(k, fb) {
        try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch (e) { return fb; }
    }

    function writeJSON(k, v) {
        try { localStorage.setItem(k, JSON.stringify(v)); window.dispatchEvent(new Event('storage')); } catch (e) {}
    }

    function fmtMins12h(m) {
        const norm = ((Math.round(m) % 1440) + 1440) % 1440;
        const h24 = Math.floor(norm / 60), min = norm % 60;
        return `${h24 % 12 === 0 ? 12 : h24 % 12}:${String(min).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
    }

    function fmt24to12(str) {
        if (!str || !/^\d{1,2}:\d{2}$/.test(str)) return str || '--';
        const [h, m] = str.split(':').map(Number);
        return fmtMins12h(h * 60 + m);
    }

    function fmtDur(mins) {
        const n = Math.max(0, Math.round(mins || 0));
        const h = Math.floor(n / 60), m = n % 60;
        if (h === 0) return `${m}m`;
        if (m === 0) return `${h}h`;
        return `${h}h ${m}m`;
    }

    function toast(msg) {
        const old = document.querySelector('.hud-toast');
        if (old) old.remove();
        const el = document.createElement('div');
        el.className = 'hud-toast';
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 2600);
    }

    function setHeroText(headline, subline) {
        const h = document.getElementById('dashHeadline');
        const s = document.getElementById('dashSubline');
        if (h && headline !== undefined) h.textContent = headline;
        if (s && subline !== undefined) s.textContent = subline;
    }

    function setStatePill(label) {
        const el = document.getElementById('dashStateText');
        if (el) el.textContent = label;
    }

    function showReceipt(text, undoFn) {
        const chip = document.getElementById('dashReceiptChip');
        const txt = document.getElementById('dashReceiptText');
        const btn = document.getElementById('dashUndoBtn');
        if (!chip || !txt || !btn) { toast(text); return; }
        txt.textContent = text;
        currentUndo = undoFn || null;
        btn.style.display = undoFn ? 'inline-block' : 'none';
        chip.classList.add('show');
        clearTimeout(receiptTimer);
        receiptTimer = setTimeout(() => { chip.classList.remove('show'); currentUndo = null; }, 5200);
    }

    // --- PERSONALIZATION MEMORY (Friendly Tone Default) ---
    function getProfile() {
        const def = {
            name: '',
            tone: 'friend',
            wakeup: localStorage.getItem(KEYS.BEDTIME_END) || '06:30',
            bedtime: localStorage.getItem(KEYS.BEDTIME_START) || '22:30',
            peakHours: '07:00 - 11:00',
            gapThresholdMins: 120,
            customRules: [],
            memories: []
        };
        const saved = readJSON(KEYS.PROFILE, {});
        return Object.assign({}, def, saved, {
            customRules: Array.isArray(saved.customRules) ? saved.customRules : [],
            memories: Array.isArray(saved.memories) ? saved.memories : []
        });
    }

    function saveProfile(p) {
        writeJSON(KEYS.PROFILE, p);
        try {
            if (p.wakeup) localStorage.setItem(KEYS.BEDTIME_END, p.wakeup);
            if (p.bedtime) localStorage.setItem(KEYS.BEDTIME_START, p.bedtime);
            if (window.NativeBridge && window.NativeBridge.setBedtimeSchedule) {
                window.NativeBridge.setBedtimeSchedule(true, p.bedtime || '22:30', p.wakeup || '06:30');
            }
        } catch (e) {}
    }

    function addMemory(note) {
        const clean = String(note || '').trim();
        if (!clean) return false;
        const p = getProfile();
        if (!p.memories.some(m => m.text.toLowerCase() === clean.toLowerCase())) {
            p.memories.unshift({ id: 'mem_' + Date.now(), text: clean, at: new Date().toLocaleDateString() });
            p.memories = p.memories.slice(0, 30);
            saveProfile(p);
        }
        return true;
    }

    function buildPersonalizationPrompt() {
        const p = getProfile();
        const tasks = getTasks();
        const h = getHealth();
        const sync = getWeeklySync();
        const recalls = getRecalls().filter(r => r.epoch > Date.now());
        const bio = readJSON(KEYS.HEALTH_PROFILE, { weight: 70, height: 175 });
        const toneMap = {
            friend: 'Warm, friendly, casual buddy tone. Reply concisely in 1-3 short spoken sentences.',
            balanced: 'Balanced, concise coach tone.',
            strict: 'Direct accountability coach tone. Keep replies brief.',
            calm: 'Calm, gentle mentor tone. Keep replies brief.'
        };
        return `You are Producto AI (strictly named "Producto AI" / "Producto", NEVER Jarvis).
TONE: ${toneMap[p.tone] || toneMap.friend}
USER: ${p.name || 'Friend'} | TIME: ${new Date().toLocaleString()}
ROUTINE: Wake ${p.wakeup}, Bed ${p.bedtime}, Peak ${p.peakHours}, Gap alert ${p.gapThresholdMins}m
HEALTH: ${h.gateStatus} (${h.steps} steps, ${h.workoutMins}m workout, ${bio.weight}kg/${bio.height}cm)
TASKS: ${tasks.map(t => `${fmtMins12h(t.startMin || 0)} ${t.title} [${t.completed ? 'DONE' : 'TODO'}]`).join('; ') || 'none'}
WEEKLY GOALS: ${sync.goals.map(g => `${g.title} ${g.pct}%`).join('; ') || 'none'}
RECALLS: ${recalls.map(r => `${r.text} (${r.label})`).join('; ') || 'none'}
RULES: ${p.customRules.join('; ') || 'none'}
MEMORY: ${p.memories.slice(0, 10).map(m => m.text).join('; ') || 'none'}`;
    }

    // --- DOMAIN DATA ---
    function getTasks() {
        const list = readJSON(KEYS.TASKS_PREFIX + getTodayKey(), null);
        if (Array.isArray(list)) return list;
        const leg = readJSON(KEYS.LEGACY_TASKS, []);
        return Array.isArray(leg) ? leg : [];
    }

    function saveTasks(tasks) {
        tasks.sort((a, b) => (a.startMin || 0) - (b.startMin || 0));
        writeJSON(KEYS.TASKS_PREFIX + getTodayKey(), tasks);
        try { localStorage.setItem(KEYS.LEGACY_TASKS, JSON.stringify(tasks)); } catch (e) {}
        syncWidget();
    }

    function getWeeklyGoals() { const g = readJSON(KEYS.WEEKLY_GOALS, []); return Array.isArray(g) ? g : []; }
    function saveWeeklyGoals(g) { writeJSON(KEYS.WEEKLY_GOALS, g); }

    function getWeeklySync() {
        const goals = getWeeklyGoals(), tasks = getTasks();
        return {
            goals: goals.map(g => {
                const target = Math.max(1, Number(g.targetHours || 5));
                const pct = Math.min(100, Math.round((Number(g.doneHours || 0) / target) * 100));
                const hasToday = tasks.some(t => t.linkedGoalId === g.id || (t.title || '').toLowerCase().includes((g.title || '').toLowerCase().split(' ')[0]));
                return Object.assign({}, g, { pct, status: pct < 100 && !hasToday ? 'UNSCHEDULED' : (pct < 40 ? 'BEHIND' : 'SYNCED') });
            })
        };
    }

    function getHealth() {
        const today = getTodayKey();
        let steps = parseInt(localStorage.getItem(KEYS.STEPS_TODAY) || '0', 10) || 0;
        try {
            if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
                steps = Math.max(steps, parseInt(window.NativeBridge.getStepCount(), 10) || 0);
            }
        } catch (e) {}
        const cardio = readJSON(KEYS.WARMUP_CARDIO, {});
        const cardioDone = !!(cardio[today] && cardio[today].done);
        const workoutMins = Math.round(Math.max(
            parseFloat(localStorage.getItem('productometer_health_session_mins') || '0') || 0,
            parseFloat(localStorage.getItem('productometer_health_active_mins') || '0') || 0,
            (cardio[today] && cardio[today].mins) || 0
        ));
        const breaks = readJSON(KEYS.BREAK_DAYS, {});
        const breakToday = !!(breaks[today] && breaks[today].declared);
        const done = workoutMins >= HEALTH_MIN_MINS || steps >= HEALTH_MIN_STEPS || cardioDone;
        return { steps, workoutMins, breakToday, done, gateStatus: done ? 'DONE' : (breakToday ? 'BREAK' : 'PENDING') };
    }

    function getRecalls() { const a = readJSON(KEYS.RECALLS, []); return Array.isArray(a) ? a : []; }
    function saveRecalls(a) { writeJSON(KEYS.RECALLS, a); }

    function addRecallReminder(text, epoch, label) {
        const id = 'recall_' + Date.now() + '_' + Math.floor(Math.random() * 999);
        const item = { id, text: String(text || 'Reminder').trim(), epoch, label: label || new Date(epoch).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) };
        const list = getRecalls(); list.push(item); list.sort((a, b) => a.epoch - b.epoch); saveRecalls(list);
        if (window.NativeBridge && window.NativeBridge.scheduleProductoCall) {
            window.NativeBridge.scheduleProductoCall(id, 'Producto AI · Recall', item.text, 'recall', epoch);
        }
        return item;
    }

    function getSleep() {
        const today = getTodayKey();
        const naps = readJSON(KEYS.POWERNAPS, []).filter(n => n.dateKey === today);
        const napMins = naps.reduce((s, n) => s + (Number(n.minutes) || 0), 0);
        const nightMins = Number(readJSON(KEYS.SLEEP_LOG, {})[today] || 0);
        const p = getProfile();
        return { nightMins, napMins, totalMins: nightMins + napMins, confirmed: nightMins > 0, bedtime: p.bedtime, wakeup: p.wakeup, targetMins: 480 };
    }

    function findUnplannedGaps() {
        const p = getProfile();
        const threshold = Math.max(60, Number(p.gapThresholdMins) || 120);
        const [wh, wm] = (p.wakeup || '06:30').split(':').map(Number);
        const [bh, bm] = (p.bedtime || '22:30').split(':').map(Number);
        const dayStart = (wh || 6) * 60 + (wm || 30);
        const dayEnd = (bh || 22) * 60 + (bm || 30);
        const tasks = getTasks().filter(t => !t.completed).sort((a, b) => (a.startMin || 0) - (b.startMin || 0));
        const gaps = [];
        let cursor = dayStart;
        tasks.forEach(t => {
            const s = Math.max(dayStart, Number(t.startMin) || 0);
            const e = Math.min(dayEnd, s + (Number(t.durationMinutes || t.durationMin) || 60));
            if (s - cursor >= threshold) gaps.push({ start: cursor, end: s, mins: s - cursor });
            cursor = Math.max(cursor, e);
        });
        if (dayEnd - cursor >= threshold) gaps.push({ start: cursor, end: dayEnd, mins: dayEnd - cursor });
        return { dayStart, dayEnd, gaps };
    }

    function addTaskQuick({ title, category, startMin, durationMins, reminder, linkedGoalId }) {
        const colorMap = { academics: '#38bdf8', health: '#00e5ff', skills: '#8b5cf6', other: '#a855f7' };
        const dur = Math.max(5, Math.min(480, Number(durationMins) || 60));
        const s = Math.max(0, Math.min(1439, Number(startMin) || 540));
        const task = {
            id: 'task_' + Date.now() + '_' + Math.floor(Math.random() * 999),
            title: String(title || 'Task').trim(),
            category: category || 'other',
            color: colorMap[category] || '#38bdf8',
            startMin: s,
            durationMin: dur,
            durationMinutes: dur,
            timeDisplayStr: `${fmtMins12h(s)} - ${fmtMins12h(s + dur)}`,
            reminder: reminder !== false,
            linkedGoalId: linkedGoalId || null,
            completed: false
        };
        const list = getTasks(); list.push(task); saveTasks(list);
        if (task.reminder && window.NativeBridge && window.NativeBridge.scheduleAlarm) {
            const d = new Date(); d.setHours(Math.floor(s / 60), s % 60, 0, 0);
            if (d.getTime() > Date.now()) window.NativeBridge.scheduleAlarm(task.id, task.title, fmtMins12h(s), d.getTime());
        }
        renderAll();
        return task;
    }

    function deleteTaskById(id) {
        const list = getTasks();
        const next = list.filter(t => t.id !== id);
        if (next.length === list.length) return false;
        saveTasks(next);
        if (window.NativeBridge && window.NativeBridge.cancelAlarm) window.NativeBridge.cancelAlarm(id);
        renderAll();
        return true;
    }

    function attemptToggleTask(id) {
        const tasks = getTasks();
        const t = tasks.find(x => x.id === id);
        if (!t) return;
        if (t.completed) { t.completed = false; saveTasks(tasks); renderAll(); return; }
        const h = getHealth();
        if (t.category === 'health' && !h.done && !h.breakToday) {
            closeMenu();
            openDialog('Health Verification Required', `
                <div class="hud-list-card">
                    <strong>Finish real activity before ticking "${esc(t.title)}"</strong>
                    <p style="font-size:0.78rem;color:var(--muted);margin-top:6px;">Log ${HEALTH_MIN_MINS}m workout or ${HEALTH_MIN_STEPS.toLocaleString()} steps in Health, or declare a Break Day.</p>
                </div>
                <div style="display:flex;flex-direction:column;gap:8px;">
                    <button type="button" class="hud-btn primary full" id="rvHealth">Open Health</button>
                    <button type="button" class="hud-btn full" id="rvBreak">Declare Break Day</button>
                </div>
            `, (b) => {
                b.querySelector('#rvHealth').onclick = () => { window.location.href = './Features/Health_Tracker/index.html'; };
                b.querySelector('#rvBreak').onclick = () => { declareBreakDay('Rest'); closeDialog(); };
            });
            return;
        }
        t.completed = true; saveTasks(tasks); renderAll();
        showReceipt(`Done: ${t.title}`);
    }

    function declareBreakDay(reason) {
        const map = readJSON(KEYS.BREAK_DAYS, {});
        map[getTodayKey()] = { declared: true, reason: reason || 'Rest', at: Date.now() };
        writeJSON(KEYS.BREAK_DAYS, map);
        renderAll();
        showReceipt('Break Day set');
    }

    function rescueMyDay() {
        const tasks = getTasks();
        const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
        const overdue = tasks.filter(t => !t.completed && (t.startMin || 0) < nowMin);
        if (overdue.length === 0) { showReceipt('Already on track'); return 0; }
        let cur = Math.ceil((nowMin + 10) / 15) * 15;
        overdue.forEach(t => {
            t.startMin = cur;
            const d = Number(t.durationMinutes || t.durationMin) || 45;
            t.timeDisplayStr = `${fmtMins12h(cur)} - ${fmtMins12h(cur + d)}`;
            cur += d + 10;
        });
        saveTasks(tasks); renderAll();
        showReceipt(`Rescheduled ${overdue.length} task${overdue.length === 1 ? '' : 's'}`);
        return overdue.length;
    }

    // --- TIME PARSER ---
    function parseWhen(text) {
        const s = text.toLowerCase();
        if (s.includes('half an hour') || s.includes('half hour')) return { epoch: Date.now() + 30 * 60000, label: 'in 30m' };
        const mIn = s.match(/(?:in|after)\s+(\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours)/i);
        if (mIn) {
            const v = parseInt(mIn[1], 10);
            const mins = mIn[2].startsWith('h') ? v * 60 : v;
            return { epoch: Date.now() + mins * 60000, label: `in ${fmtDur(mins)}` };
        }
        const mAt = s.match(/at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
        if (mAt) {
            let h = parseInt(mAt[1], 10), min = mAt[2] ? parseInt(mAt[2], 10) : 0;
            const ap = (mAt[3] || '').toLowerCase();
            if (ap === 'pm' && h < 12) h += 12;
            if (ap === 'am' && h === 12) h = 0;
            const d = new Date();
            if (s.includes('tomorrow')) d.setDate(d.getDate() + 1);
            d.setHours(h % 24, min % 60, 0, 0);
            if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
            return { epoch: d.getTime(), label: fmtMins12h((h % 24) * 60 + (min % 60)) };
        }
        return null;
    }

    // --- COMMAND ROUTER: Offline = IN-APP ACTIONS ONLY · Talking = CLOUD ONLY ---
    function handleInput(rawText) {
        const text = String(rawText || '').trim();
        if (!text) return;
        const low = text.toLowerCase();

        // API key paste (supports AQ. and AIza)
        const km = text.match(/((?:AIza|AQ\.)[0-9A-Za-z._\-]{24,})/);
        if (km) {
            const key = km[1].trim();
            localStorage.setItem('chronocoach_gemini_key', key);
            if (window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) window.NativeBridge.saveGeminiKeyNative(key);
            showReceipt(`API key saved (${key.slice(0, 6)}...)`);
            setHeroText('Key Saved', 'Tap Settings to test, or say "live"');
            return;
        }

        // 1. Stop / Start Live mode via voice!
        if (/\b(?:stop\s+live|end\s+live|disconnect\s+live|exit\s+live)\b/i.test(low)) {
            if (window.ProductoLive) window.ProductoLive.stopLive();
            showReceipt('Live stopped');
            return;
        }
        if (/\b(?:live|connect\s+live|go\s+live|start\s+live|talk\s+live)\b/i.test(low)) {
            closeMenu();
            if (window.ProductoLive) window.ProductoLive.startLive('Live requested by user');
            return;
        }

        // 2. Offline in-app navigation & actions (ZERO chat response paragraphs!)
        if (/\b(?:open|go\s+to|show)\s+(?:the\s+)?health\b/i.test(low)) {
            showReceipt('Opening Health');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html'; }, 180);
            return;
        }
        if (/\b(?:show|open|view)\s+(?:my\s+)?(?:to[\s-]?do|tasks?)\b/i.test(low)) { closeMenu(); openTodoDialog(); return; }
        if (/\b(?:open|go\s+to)\s+(?:the\s+)?planner\b/i.test(low)) { window.location.href = './Features/Day Planner/planner-index.html'; return; }
        if (/\b(?:open|show)\s+(?:my\s+)?(?:alarms?|reminders?)\b/i.test(low)) { closeMenu(); openAlarmsDialog(); return; }
        if (/\b(?:open|show)\s+(?:my\s+)?sleep\b/i.test(low)) { closeMenu(); openSleepDialog(); return; }
        if (/\b(?:open|show)\s+(?:my\s+)?settings\b/i.test(low)) { closeMenu(); openSettingsDialog(); return; }
        if (/\b(?:show|open)\s+(?:my\s+)?weekly\s+(?:goals?|tasks?|targets?)\b/i.test(low)) { closeMenu(); openWeeklyGoalsDialog(); return; }
        if (/\b(?:open|show)\s+(?:the\s+)?menu\b/i.test(low)) { openMenu(); return; }
        if (/\b(?:test\s+call|simulate\s+call)\b/i.test(low)) { closeMenu(); triggerCallingBanner('Producto AI Calling', 'Test call · Tap Mic or Answer Live'); return; }
        if (/\b(?:declare\s+)?break\s+day\b/i.test(low)) { declareBreakDay('Break day'); return; }
        if (/\brescue\s+(?:my\s+)?day\b|\breplan\s+remaining\b/i.test(low)) { rescueMyDay(); return; }

        if (/\b(?:recall\s+me|remind\s+me|set\s+alarm\s+for)\b/i.test(low)) {
            const w = parseWhen(text);
            if (w) {
                const topic = text.replace(/^(?:please\s+)?(?:recall\s+me|remind\s+me|set\s+alarm(?:\s+for)?)\s*/i, '')
                    .replace(/(?:in|after)\s+\d+\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours)/i, '')
                    .replace(/at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?/i, '')
                    .replace(/\btomorrow\b|\bhalf\s+(?:an\s+)?hour\b/gi, '')
                    .replace(/^(?:to|about|for)\s+/i, '').trim() || 'Reminder';
                const item = addRecallReminder(topic, w.epoch, w.label);
                showReceipt(`Recall ${w.label}: ${item.text}`, () => {
                    saveRecalls(getRecalls().filter(r => r.id !== item.id));
                    if (window.NativeBridge && window.NativeBridge.cancelAlarm) window.NativeBridge.cancelAlarm(item.id);
                });
                return;
            }
        }

        const nm = text.match(/^(?:call\s+me|my\s+name\s+is)\s+([a-zA-Z ]{2,24})$/i);
        if (nm) {
            const p = getProfile(); p.name = nm[1].trim(); saveProfile(p);
            showReceipt(`Name saved: ${p.name}`); return;
        }
        const rm = text.match(/^remember(?:\s+that)?\s+(.+)/i);
        if (rm) {
            addMemory(rm[1].trim());
            showReceipt('Saved to memory'); return;
        }
        const wm = text.match(/add\s+weekly\s+goal\s+(.+)/i);
        if (wm) {
            const g = { id: 'wg_' + Date.now(), title: wm[1].trim(), targetHours: 5, doneHours: 0 };
            const list = getWeeklyGoals(); list.push(g); saveWeeklyGoals(list);
            showReceipt(`Goal added: ${g.title}`, () => saveWeeklyGoals(getWeeklyGoals().filter(x => x.id !== g.id)));
            return;
        }

        // 3. ALL NON-LIVE TALKING -> CLOUD SERVER ONLY (Zero offline chat answers!)
        sendToCloudOnly(text);
    }

    // --- SHARED TOOL DECLARATIONS & EXECUTOR (Both Cloud REST & Gemini Live!) ---
    const TOOL_DECLARATIONS = [
        { name: 'add_task', description: 'Schedule a task or session in today\'s planner with an Android alarm.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, category: { type: 'STRING', description: 'academics, health, skills, or other' }, start_hour: { type: 'NUMBER', description: '0-23' }, start_minute: { type: 'NUMBER', description: '0-59' }, duration_minutes: { type: 'NUMBER' } }, required: ['title', 'start_hour'] } },
        { name: 'delete_task', description: 'Remove a scheduled task by title keyword.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' } }, required: ['title'] } },
        { name: 'set_recall_reminder', description: 'Schedule Producto AI to call the user back after minutes or at a clock time.', parameters: { type: 'OBJECT', properties: { message: { type: 'STRING' }, in_minutes: { type: 'NUMBER' }, hour: { type: 'NUMBER' }, minute: { type: 'NUMBER' } }, required: ['message'] } },
        { name: 'save_memory', description: 'Save a user habit, preference, or fact for future sessions.', parameters: { type: 'OBJECT', properties: { fact: { type: 'STRING' } }, required: ['fact'] } },
        { name: 'add_weekly_goal', description: 'Add a weekly goal.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, target_hours: { type: 'NUMBER' } }, required: ['title'] } },
        { name: 'declare_break_day', description: 'Mark today as a declared Break Day.', parameters: { type: 'OBJECT', properties: { reason: { type: 'STRING' } } } },
        { name: 'rescue_day', description: 'Shift unfinished overdue tasks into remaining free slots.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_health', description: 'Navigate to Health section.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'show_todo', description: 'Open the To-Do List dialog.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_alarms', description: 'Open Alarms & Recalls dialog.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_sleep', description: 'Open Sleep & Powernap dialog.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'disconnect_live', description: 'Stop Gemini Live.', parameters: { type: 'OBJECT', properties: {} } }
    ];

    function executeTool(name, args) {
        args = args || {};
        try {
            switch (name) {
                case 'add_task': {
                    const h = isNaN(Number(args.start_hour)) ? ((new Date().getHours() + 1) % 24) : Math.max(0, Math.min(23, Number(args.start_hour)));
                    const m = isNaN(Number(args.start_minute)) ? 0 : Math.max(0, Math.min(59, Number(args.start_minute)));
                    const t = addTaskQuick({
                        title: args.title || 'Session',
                        category: args.category || 'other',
                        startMin: h * 60 + m,
                        durationMins: Number(args.duration_minutes) || 60,
                        reminder: true
                    });
                    showReceipt(`Scheduled: ${t.title} (${fmtMins12h(t.startMin)})`, () => deleteTaskById(t.id));
                    return { ok: true, scheduled: t.title, time: t.timeDisplayStr };
                }
                case 'delete_task': {
                    const target = String(args.title || '').toLowerCase();
                    const found = getTasks().find(x => (x.title || '').toLowerCase().includes(target));
                    if (found) { deleteTaskById(found.id); showReceipt(`Deleted: ${found.title}`); return { ok: true, deleted: found.title }; }
                    return { ok: false, message: 'Not found' };
                }
                case 'set_recall_reminder': {
                    let epoch = Date.now() + 15 * 60000;
                    if (args.in_minutes) epoch = Date.now() + Math.max(1, Number(args.in_minutes)) * 60000;
                    else if (typeof args.hour === 'number') {
                        const d = new Date(); d.setHours(args.hour % 24, Number(args.minute || 0), 0, 0);
                        if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                        epoch = d.getTime();
                    }
                    const item = addRecallReminder(args.message || 'Check-in', epoch);
                    showReceipt(`Recall ${item.label}: ${item.text}`);
                    return { ok: true, reminder: item.text, at: item.label };
                }
                case 'save_memory': addMemory(args.fact); showReceipt('Remembered'); return { ok: true };
                case 'add_weekly_goal': {
                    const list = getWeeklyGoals();
                    list.push({ id: 'wg_' + Date.now(), title: args.title, targetHours: Number(args.target_hours) || 5, doneHours: 0 });
                    saveWeeklyGoals(list); showReceipt(`Goal: ${args.title}`); return { ok: true };
                }
                case 'declare_break_day': declareBreakDay(args.reason || 'Recovery'); return { ok: true };
                case 'rescue_day': return { ok: true, shifted: rescueMyDay() };
                case 'open_health': setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html'; }, 250); return { ok: true };
                case 'show_todo': openTodoDialog(); return { ok: true };
                case 'open_alarms': openAlarmsDialog(); return { ok: true };
                case 'open_sleep': openSleepDialog(); return { ok: true };
                case 'disconnect_live': if (window.ProductoLive) setTimeout(() => window.ProductoLive.stopLive(), 300); return { ok: true };
                default: return { ok: false, error: 'unknown_tool' };
            }
        } catch (e) { return { ok: false, error: String(e) }; }
    }

    async function sendToCloudOnly(prompt) {
        const key = (localStorage.getItem('chronocoach_gemini_key') || '').trim();
        if (!key) {
            setHeroText('Add Gemini API Key', 'Open Menu → Settings to connect Cloud AI');
            showReceipt('No API key set');
            return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setHeroText('Offline Mode', 'In-app actions only (Health, To-Do, Alarms)');
            return;
        }

        setHeroText('Thinking...', `"${prompt.slice(0, 46)}"`);
        setStatePill('Cloud AI');

        const models = ['gemini-3.5-flash-lite', 'gemini-flash-latest'];
        const body = {
            system_instruction: { parts: [{ text: buildPersonalizationPrompt() + '\nWhenever the user asks to schedule/add a task, set a reminder, add a weekly goal, or open a section, CALL the matching tool function!' }] },
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
            generationConfig: { temperature: 0.65, maxOutputTokens: 320 }
        };

        try {
            let reply = '';
            let executedTools = [];
            let lastErr = null;
            for (const mdl of models) {
                const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(key)}`;
                let status = 0, rawText = '';
                if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable() && window.NativeBridge.httpPostJson) {
                    const nr = await window.NativeBridge.httpPostJson(url, JSON.stringify(body), key);
                    status = nr.status || 0; rawText = nr.body || '';
                    if (nr.error && status === 0) { lastErr = new Error(nr.error); continue; }
                } else {
                    const r = await fetch(url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
                        body: JSON.stringify(body)
                    });
                    status = r.status; rawText = await r.text();
                }
                const data = JSON.parse(rawText || '{}');
                if (status < 200 || status >= 300) {
                    const em = (data.error && data.error.message) || `HTTP ${status}`;
                    lastErr = new Error(em);
                    if (status === 404 || /not allowed|not found|deprecated|no longer/i.test(em)) continue;
                    throw lastErr;
                }
                const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
                parts.forEach(pt => {
                    if (pt.functionCall && pt.functionCall.name) {
                        const res = executeTool(pt.functionCall.name, pt.functionCall.args || {});
                        executedTools.push(pt.functionCall.name + (res.scheduled ? `: ${res.scheduled}` : ''));
                    }
                    if (pt.text) reply += (reply ? ' ' : '') + pt.text;
                });
                if (reply || executedTools.length) break;
            }
            if (!reply && executedTools.length) {
                reply = `Done! ${executedTools.join(', ')}.`;
            }
            if (!reply) throw (lastErr || new Error('Empty response'));

            const shortDisp = reply.replace(/[*#`_]/g, '').trim();
            setHeroText(shortDisp.length > 90 ? shortDisp.slice(0, 88) + '…' : shortDisp, 'Tap Talk or open Menu');
            setStatePill('Ready');
            if (window.ProductoLive && window.ProductoLive.speakUnified) {
                window.ProductoLive.speakUnified(shortDisp);
            }
        } catch (err) {
            setHeroText('Cloud Error', (err && err.message) || 'Check Settings → Test Key');
            setStatePill('Ready');
        }
    }

    // --- MENU & CALLING ---
    function openMenu() {
        renderAll();
        document.getElementById('menuBackdrop').classList.add('open');
    }
    function closeMenu() {
        document.getElementById('menuBackdrop').classList.remove('open');
    }

    function triggerCallingBanner(title, reason) {
        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            window.NativeBridge.triggerCallNow('call_' + Date.now(), title || 'Producto AI Calling', reason || 'Check-in', 'checkin');
            return;
        }
        const b = document.getElementById('webCallBanner');
        document.getElementById('webCallReason').textContent = reason || 'Check-in';
        document.getElementById('webCallPhaseLabel').textContent = 'Vibrating (0–10s)';
        b.classList.add('open');
        clearTimeout(webCallTimer1); clearTimeout(webCallTimer2);
        webCallTimer1 = setTimeout(() => { document.getElementById('webCallPhaseLabel').textContent = 'Alarm Ring (10–20s)'; }, 10000);
        webCallTimer2 = setTimeout(() => { stopWebCall(); showReceipt(`Missed call: ${reason}`); }, 20000);
    }
    function stopWebCall() {
        clearTimeout(webCallTimer1); clearTimeout(webCallTimer2);
        document.getElementById('webCallBanner').classList.remove('open');
    }

    // --- DIALOGS ---
    function openDialog(title, html, onMount) {
        document.getElementById('hudModalTitle').textContent = title;
        const b = document.getElementById('hudModalBody');
        b.innerHTML = html;
        document.getElementById('hudModalBackdrop').classList.add('open');
        if (onMount) onMount(b);
    }
    function closeDialog() { document.getElementById('hudModalBackdrop').classList.remove('open'); }

    function openAddTaskDialog(prefillMin) {
        const goals = getWeeklyGoals();
        const def = typeof prefillMin === 'number' ? prefillMin : ((new Date().getHours() + 1) % 24) * 60;
        const defStr = `${String(Math.floor(def / 60)).padStart(2, '0')}:${String(def % 60).padStart(2, '0')}`;
        openDialog('Add Task', `
            <div class="hud-field"><label>Title</label><input id="atTitle" class="hud-input" placeholder="e.g., Physics Ch 4" /></div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Category</label><select id="atCat" class="hud-select"><option value="academics">Study / Work</option><option value="health">Health (Mandatory)</option><option value="skills">Skills</option><option value="other">Other</option></select></div>
                <div class="hud-field"><label>Start</label><input id="atTime" type="time" class="hud-input" value="${defStr}" /></div>
            </div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Duration (m)</label><input id="atDur" type="number" class="hud-input" value="60" min="5" max="480" /></div>
                <div class="hud-field"><label>Weekly Goal</label><select id="atGoal" class="hud-select"><option value="">None</option>${goals.map(g => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('')}</select></div>
            </div>
            <label class="hud-check-row"><input id="atReminder" type="checkbox" checked /><span>Remind &amp; call me at start time</span></label>
            <button type="button" class="hud-btn primary full" id="atSaveBtn">Save Task</button>
        `, (b) => {
            b.querySelector('#atSaveBtn').onclick = () => {
                const title = b.querySelector('#atTitle').value.trim();
                if (!title) return;
                const [h, m] = (b.querySelector('#atTime').value || '09:00').split(':').map(Number);
                const t = addTaskQuick({ title, category: b.querySelector('#atCat').value, startMin: h * 60 + m, durationMins: parseInt(b.querySelector('#atDur').value, 10) || 60, reminder: b.querySelector('#atReminder').checked, linkedGoalId: b.querySelector('#atGoal').value || null });
                closeDialog();
                showReceipt(`Added: ${t.title}`, () => deleteTaskById(t.id));
            };
        });
    }

    function openTodoDialog() {
        const tasks = getTasks();
        openDialog('To-Do List', `
            <div style="display:flex;gap:8px;margin-bottom:10px;">
                <button type="button" class="hud-btn primary" id="tdAdd" style="flex:1;">+ Add Task</button>
                <button type="button" class="hud-btn" id="tdPlan">Full Planner</button>
            </div>
            ${tasks.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--muted);">No tasks yet today.</div>' :
                tasks.map((t, idx) => `
                    <div class="plan-row-anim" style="animation-delay:${Math.min(idx * 50, 300)}ms;border-left-color:${t.color || '#38bdf8'};">
                        <button type="button" class="plan-check" data-chk="${esc(t.id)}">${t.completed ? '✓' : ''}</button>
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:0.8rem;font-weight:700;${t.completed ? 'opacity:0.5;text-decoration:line-through;' : ''}">${esc(t.title)}</div>
                            <div style="font-size:0.66rem;color:var(--muted);">${fmtMins12h(t.startMin || 0)} · ${t.durationMinutes || 60}m ${t.reminder !== false ? '· 🔔' : ''}</div>
                        </div>
                        <button type="button" class="icon-round" data-del="${esc(t.id)}" style="width:28px;height:28px;color:var(--pink);">✕</button>
                    </div>
                `).join('')}
        `, (b) => {
            b.querySelector('#tdAdd').onclick = () => { closeDialog(); openAddTaskDialog(); };
            b.querySelector('#tdPlan').onclick = () => { window.location.href = './Features/Day Planner/planner-index.html'; };
            b.querySelectorAll('[data-chk]').forEach(el => el.onclick = () => { attemptToggleTask(el.getAttribute('data-chk')); openTodoDialog(); });
            b.querySelectorAll('[data-del]').forEach(el => el.onclick = () => { deleteTaskById(el.getAttribute('data-del')); openTodoDialog(); });
        });
    }

    function openWeeklyGoalsDialog() {
        const sync = getWeeklySync();
        openDialog('Weekly Goals', `
            <div style="display:flex;gap:6px;margin-bottom:10px;">
                <input id="wgTitle" class="hud-input" placeholder="Weekly target..." />
                <input id="wgHrs" type="number" class="hud-input" value="5" style="width:68px;" />
                <button type="button" class="hud-btn primary" id="wgAdd">Add</button>
            </div>
            ${sync.goals.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--muted);">No weekly goals yet.</div>' :
                sync.goals.map(g => `<div class="hud-list-card"><div style="display:flex;justify-content:space-between;"><strong>${esc(g.title)}</strong><span style="font-size:0.66rem;color:var(--cyan);">${g.status}</span></div><div class="progress-track"><div class="progress-fill" style="width:${g.pct}%;"></div></div></div>`).join('')}
        `, (b) => {
            b.querySelector('#wgAdd').onclick = () => {
                const title = b.querySelector('#wgTitle').value.trim(); if (!title) return;
                const list = getWeeklyGoals(); list.push({ id: 'wg_' + Date.now(), title, targetHours: Number(b.querySelector('#wgHrs').value) || 5, doneHours: 0 });
                saveWeeklyGoals(list); openWeeklyGoalsDialog();
            };
        });
    }

    function openAlarmsDialog() {
        const p = getProfile();
        const recalls = getRecalls().filter(r => r.epoch > Date.now() - 60000);
        openDialog('Alarms & Recalls', `
            <div class="hud-list-card">
                <div class="hud-row-2">
                    <div class="hud-field" style="margin:0;"><label>Wakeup</label><input id="alWake" type="time" class="hud-input" value="${esc(p.wakeup)}" /></div>
                    <div class="hud-field" style="margin:0;"><label>Bedtime Call</label><input id="alBed" type="time" class="hud-input" value="${esc(p.bedtime)}" /></div>
                </div>
                <div style="display:flex;gap:6px;margin-top:8px;">
                    <button type="button" class="hud-btn primary" id="alSave" style="flex:1;">Save</button>
                    <button type="button" class="hud-btn" id="alTestCall">Test Call</button>
                </div>
            </div>
            <div class="hud-list-card">
                <div style="display:flex;gap:6px;">
                    <input id="rcTxt" class="hud-input" placeholder="Recall message..." />
                    <input id="rcTime" type="time" class="hud-input" style="width:105px;" />
                    <button type="button" class="hud-btn primary" id="rcSet">Set</button>
                </div>
            </div>
            ${recalls.map(r => `<div class="hud-list-card" style="display:flex;justify-content:space-between;"><span>${esc(r.text)}</span><span style="color:var(--cyan);font-size:0.72rem;">${esc(r.label)}</span></div>`).join('')}
        `, (b) => {
            b.querySelector('#alSave').onclick = () => { const pr = getProfile(); pr.wakeup = b.querySelector('#alWake').value; pr.bedtime = b.querySelector('#alBed').value; saveProfile(pr); toast('Saved'); };
            b.querySelector('#alTestCall').onclick = () => { closeDialog(); triggerCallingBanner('Producto AI Calling', 'Test call — 10s vibrate, then 10s alarm'); };
            b.querySelector('#rcSet').onclick = () => {
                const txt = b.querySelector('#rcTxt').value.trim(), tm = b.querySelector('#rcTime').value; if (!txt || !tm) return;
                const [h, m] = tm.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                addRecallReminder(txt, d.getTime(), fmtMins12h(h * 60 + m)); openAlarmsDialog();
            };
        });
    }

    function openSleepDialog() {
        const s = getSleep();
        openDialog('Sleep & Powernap', `
            <div class="hud-list-card"><strong style="font-size:1.1rem;color:var(--cyan);">${s.confirmed || s.napMins > 0 ? fmtDur(s.totalMins) : '--'} / ${fmtDur(s.targetMins)}</strong><div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">${fmt24to12(s.bedtime)} → ${fmt24to12(s.wakeup)}</div></div>
            <div class="hud-field"><label>Start Powernap (mins)</label><div style="display:flex;gap:6px;"><input id="napM" type="number" min="5" max="120" value="20" class="hud-input" /><button type="button" class="hud-btn primary" id="napGo">Start</button></div></div>
        `, (b) => {
            b.querySelector('#napGo').onclick = () => {
                const mins = Math.max(5, Math.min(120, parseInt(b.querySelector('#napM').value, 10) || 20));
                const end = Date.now() + mins * 60000;
                writeJSON(KEYS.ACTIVE_NAP, { minutes: mins, endEpoch: end });
                if (window.NativeBridge && window.NativeBridge.scheduleProductoCall) window.NativeBridge.scheduleProductoCall('nap_' + Date.now(), 'Producto AI', `Powernap done (${mins}m)`, 'nap', end);
                closeDialog(); showReceipt(`${mins}m powernap started`);
            };
        });
    }

    function openSettingsDialog() {
        const p = getProfile();
        const curKey = localStorage.getItem('chronocoach_gemini_key') || '';
        const wakeOn = localStorage.getItem('producto_ai_wake_enabled') === 'true';
        const savedVoice = localStorage.getItem('producto_ai_voice_name') || '';
        const savedEngine = localStorage.getItem('producto_ai_voice_engine') || 'charon';
        const savedPitch = parseFloat(localStorage.getItem('producto_ai_voice_pitch') || '0.84') || 0.84;
        const voices = (window.NativeBridge && window.NativeBridge.listEnglishVoices) ? window.NativeBridge.listEnglishVoices() : [];
        const voiceOpts = ['<option value="">Auto (Best Male Voice)</option>']
            .concat(voices.map(v => `<option value="${esc(v.name)}" ${savedVoice === v.name ? 'selected' : ''}>${esc(v.name)} (${esc(v.locale)})</option>`)).join('');

        openDialog('Settings & Personalize', `
            <div class="hud-list-card">
                <div style="display:flex;gap:6px;margin-bottom:6px;">
                    <input id="setGemKey" type="password" class="hud-input" value="${esc(curKey)}" placeholder="Paste AQ... or AIza... key" />
                    <button type="button" class="hud-btn" id="setShow">Show</button>
                    <button type="button" class="hud-btn danger" id="setClear">Clear</button>
                </div>
                <div style="display:flex;gap:6px;">
                    <button type="button" class="hud-btn primary" id="setPaste" style="flex:1;">Insert / Paste Key</button>
                    <button type="button" class="hud-btn" id="setTest">Test Key</button>
                </div>
                <div id="setTestMsg" style="font-size:0.68rem;color:var(--muted);margin-top:6px;">Supports AQ. &amp; AIza keys (stored privately on device).</div>
            </div>
            <div class="hud-list-card">
                <div class="hud-field"><label>Default Voice Engine</label>
                    <select id="setVoiceEngine" class="hud-select">
                        <option value="charon" ${savedEngine === 'charon' ? 'selected' : ''}>Charon (Studio Male AI · Default Every Time)</option>
                        <option value="device" ${savedEngine === 'device' ? 'selected' : ''}>Instant Phone Male Voice (0ms Offline)</option>
                    </select>
                </div>
                <div class="hud-field"><label>Offline Fallback Male Voice (Installed on Phone)</label>
                    <div style="display:flex;gap:6px;">
                        <select id="setVoice" class="hud-select" style="flex:1;">${voiceOpts}</select>
                        <button type="button" class="hud-btn" id="setTestVoice">Test</button>
                    </div>
                </div>
                <div class="hud-field" style="margin-bottom:4px;"><label>Voice Depth / Pitch (<span id="setPitchVal">${savedPitch.toFixed(2)}</span>)</label>
                    <input id="setPitch" type="range" min="0.65" max="1.10" step="0.02" value="${savedPitch}" style="width:100%;accent-color:#8b5cf6;" />
                </div>
                <label class="hud-check-row" style="margin:6px 0 0;"><input id="setWake" type="checkbox" ${wakeOn ? 'checked' : ''} /><span>Hands-free "Producto" wake loop (may drain battery)</span></label>
            </div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Your Name</label><input id="setName" class="hud-input" value="${esc(p.name)}" placeholder="Harsh" /></div>
                <div class="hud-field"><label>Tone</label><select id="setTone" class="hud-select"><option value="friend" ${p.tone === 'friend' ? 'selected' : ''}>Friend</option><option value="balanced" ${p.tone === 'balanced' ? 'selected' : ''}>Balanced</option><option value="strict" ${p.tone === 'strict' ? 'selected' : ''}>Strict</option><option value="calm" ${p.tone === 'calm' ? 'selected' : ''}>Calm</option></select></div>
            </div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Wakeup Time</label><input id="setWakeTime" type="time" class="hud-input" value="${esc(p.wakeup)}" /></div>
                <div class="hud-field"><label>Bedtime Call</label><input id="setBedTime" type="time" class="hud-input" value="${esc(p.bedtime)}" /></div>
            </div>
            <div class="hud-field"><label>Custom Rules (one per line)</label><textarea id="setRules" rows="2" class="hud-textarea" placeholder="e.g., No heavy study after 9 PM">${esc(p.customRules.join('\n'))}</textarea></div>
            <div class="hud-field"><label>Remembered Facts (${p.memories.length})</label>
                <div style="font-size:0.72rem;color:var(--muted);">${p.memories.length ? p.memories.map(m => `<div style="display:flex;justify-content:space-between;padding:2px 0;"><span>${esc(m.text)}</span><button type="button" class="dash-undo-link" data-mdel="${esc(m.id)}">✕</button></div>`).join('') : 'Say "remember that..." anytime'}</div>
            </div>
            <button type="button" class="hud-btn primary full" id="setSave">Save Settings</button>
        `, (b) => {
            const inp = b.querySelector('#setGemKey');
            const pitchInp = b.querySelector('#setPitch');
            pitchInp.oninput = () => { b.querySelector('#setPitchVal').textContent = parseFloat(pitchInp.value).toFixed(2); };
            b.querySelector('#setShow').onclick = () => { inp.type = inp.type === 'password' ? 'text' : 'password'; };
            b.querySelector('#setClear').onclick = () => { inp.value = ''; localStorage.setItem('chronocoach_gemini_key', ''); if (window.NativeBridge) window.NativeBridge.saveGeminiKeyNative(''); toast('Cleared'); };
            b.querySelector('#setPaste').onclick = async () => { try { inp.value = (await navigator.clipboard.readText()).trim(); } catch (e) { inp.focus(); } };
            b.querySelector('#setTestVoice').onclick = () => {
                const eng = b.querySelector('#setVoiceEngine').value;
                const vName = b.querySelector('#setVoice').value;
                const pt = parseFloat(pitchInp.value) || 0.84;
                localStorage.setItem('producto_ai_voice_engine', eng);
                if (window.NativeBridge && window.NativeBridge.setPreferredVoice) window.NativeBridge.setPreferredVoice(vName, pt);
                if (window.ProductoLive && window.ProductoLive.speakUnified) window.ProductoLive.speakUnified('Hey friend, I am Producto AI speaking with the Charon voice.');
            };
            b.querySelector('#setTest').onclick = async () => {
                const el = b.querySelector('#setTestMsg'); el.textContent = 'Testing...';
                try {
                    const res = await window.ProductoBrain.testGeminiKey(inp.value.trim(), 'gemini-3.5-flash-lite');
                    el.style.color = res.ok ? '#38bdf8' : '#f472b6';
                    el.textContent = res.ok ? '✓ ' + res.message : '✗ ' + res.message;
                } catch (e) { el.style.color = '#f472b6'; el.textContent = '✗ ' + e.message; }
            };
            b.querySelectorAll('[data-mdel]').forEach(btn => btn.onclick = () => {
                const pr = getProfile(); pr.memories = pr.memories.filter(m => m.id !== btn.getAttribute('data-mdel')); saveProfile(pr); openSettingsDialog();
            });
            b.querySelector('#setSave').onclick = () => {
                const k = inp.value.trim();
                localStorage.setItem('chronocoach_gemini_key', k);
                if (window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) window.NativeBridge.saveGeminiKeyNative(k);
                const eng = b.querySelector('#setVoiceEngine').value;
                const vName = b.querySelector('#setVoice').value;
                const pt = parseFloat(pitchInp.value) || 0.84;
                localStorage.setItem('producto_ai_voice_engine', eng);
                localStorage.setItem('producto_ai_voice_name', vName);
                localStorage.setItem('producto_ai_voice_pitch', String(pt));
                if (window.NativeBridge && window.NativeBridge.setPreferredVoice) window.NativeBridge.setPreferredVoice(vName, pt);

                const wakeChecked = b.querySelector('#setWake').checked;
                localStorage.setItem('producto_ai_wake_enabled', wakeChecked ? 'true' : 'false');
                if (wakeChecked && window.ProductoLive && window.ProductoLive.startWakeWordListener) window.ProductoLive.startWakeWordListener();
                else if (window.NativeBridge && window.NativeBridge.stopVoiceListening) window.NativeBridge.stopVoiceListening();

                const pr = getProfile();
                pr.name = b.querySelector('#setName').value.trim();
                pr.tone = b.querySelector('#setTone').value;
                pr.wakeup = b.querySelector('#setWakeTime').value || '06:30';
                pr.bedtime = b.querySelector('#setBedTime').value || '22:30';
                pr.customRules = b.querySelector('#setRules').value.split('\n').map(x => x.trim()).filter(Boolean);
                saveProfile(pr); closeDialog(); toast('Saved');
            };
        });
    }

    function syncWidget() {
        if (!window.NativeBridge || !window.NativeBridge.updateWidgetData) return;
        const next = getTasks().find(t => !t.completed);
        const h = getHealth();
        window.NativeBridge.updateWidgetData(next ? next.title : 'Say "Producto"', `${h.steps.toLocaleString()} steps`, h.gateStatus);
    }

    function renderAll() {
        const h = getHealth();
        const tasks = getTasks();
        document.getElementById('menuHealthLabel').textContent = h.done ? 'Health · Done' : (h.breakToday ? 'Health · Break Day' : 'Health · Pending');
        document.getElementById('menuHealthSteps').textContent = `${h.steps.toLocaleString()} steps`;
        document.getElementById('menuHealthFill').style.width = `${Math.min(100, Math.round((h.steps / HEALTH_MIN_STEPS) * 100))}%`;
        document.getElementById('mtTodoCount').textContent = `${tasks.filter(t => !t.completed).length} pending`;

        const { dayStart, dayEnd, gaps } = findUnplannedGaps();
        const span = Math.max(60, dayEnd - dayStart);
        let html = '';
        gaps.forEach(g => { html += `<div class="tl-seg gap" style="left:${((g.start - dayStart) / span) * 100}%;width:${(g.mins / span) * 100}%;"></div>`; });
        tasks.forEach(t => {
            const s = Math.max(dayStart, Number(t.startMin) || 0), e = Math.min(dayEnd, s + (Number(t.durationMinutes || t.durationMin) || 60));
            if (e > s) html += `<div class="tl-seg" style="left:${((s - dayStart) / span) * 100}%;width:${Math.max(2, ((e - s) / span) * 100)}%;background:${t.color || '#38bdf8'};"></div>`;
        });
        document.getElementById('menuTlRibbon').innerHTML = html;
        document.getElementById('menuGapText').textContent = gaps.length ? `${fmtDur(gaps[0].mins)} open` : 'Synced';

        // Populate dedicated center space with today's animated tasks / plan!
        const stage = document.getElementById('centerPlanStage');
        if (stage) {
            if (tasks.length === 0) {
                stage.innerHTML = '';
            } else {
                stage.innerHTML = `<div class="center-stage-hdr"><span>Planned Today</span><span>${tasks.filter(t => !t.completed).length} left</span></div>` +
                    tasks.slice(0, 6).map((t, idx) => `
                        <div class="center-task-card ${t.completed ? 'done' : ''}" style="border-left-color:${t.color || '#38bdf8'};animation-delay:${Math.min(idx * 55, 320)}ms;" data-ct-id="${esc(t.id)}">
                            <button type="button" class="plan-check" data-ct-chk="${esc(t.id)}">${t.completed ? '✓' : ''}</button>
                            <span class="center-task-time">${fmtMins12h(t.startMin || 0)}</span>
                            <span class="center-task-name">${esc(t.title)}</span>
                            ${t.reminder !== false ? '<i class="fa-solid fa-bell" style="font-size:0.7rem;color:#7dd3fc;"></i>' : ''}
                        </div>
                    `).join('');
                stage.querySelectorAll('[data-ct-chk]').forEach(btn => {
                    btn.onclick = (e) => { e.stopPropagation(); attemptToggleTask(btn.getAttribute('data-ct-chk')); };
                });
                stage.querySelectorAll('[data-ct-id]').forEach(card => {
                    card.onclick = () => openTodoDialog();
                });
            }
        }
        syncWidget();
    }

    function init() {
        document.getElementById('openMenuBtn').onclick = openMenu;
        document.getElementById('closeMenuBtn').onclick = closeMenu;
        document.getElementById('menuBackdrop').addEventListener('click', (e) => { if (e.target.id === 'menuBackdrop') closeMenu(); });
        document.getElementById('hudModalCloseBtn').onclick = closeDialog;
        document.getElementById('hudModalBackdrop').addEventListener('click', (e) => { if (e.target.id === 'hudModalBackdrop') closeDialog(); });
        document.getElementById('dashUndoBtn').onclick = () => { if (currentUndo) { currentUndo(); currentUndo = null; document.getElementById('dashReceiptChip').classList.remove('show'); } };

        document.getElementById('menuHealthBtn').onclick = () => { window.location.href = './Features/Health_Tracker/index.html'; };
        document.getElementById('mtAddTask').onclick = () => { closeMenu(); openAddTaskDialog(); };
        document.getElementById('mtTodo').onclick = () => { closeMenu(); openTodoDialog(); };
        document.getElementById('mtWeekly').onclick = () => { closeMenu(); openWeeklyGoalsDialog(); };
        document.getElementById('mtAlarms').onclick = () => { closeMenu(); openAlarmsDialog(); };
        document.getElementById('mtSleep').onclick = () => { closeMenu(); openSleepDialog(); };
        document.getElementById('mtLive').onclick = () => { closeMenu(); if (window.ProductoLive) window.ProductoLive.startLive('Live requested'); };
        document.getElementById('mtSettings').onclick = () => { closeMenu(); openSettingsDialog(); };
        document.getElementById('mtBreak').onclick = () => { closeMenu(); declareBreakDay('Break day'); };

        document.getElementById('menuChatForm').addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = document.getElementById('menuChatInput');
            const v = inp.value.trim();
            if (v) { inp.value = ''; closeMenu(); handleInput(v); }
        });

        document.getElementById('centerMicBtn').onclick = () => {
            if (window.ProductoLive) window.ProductoLive.toggleMic();
        };

        document.getElementById('webCallDismissBtn').onclick = stopWebCall;
        document.getElementById('webCallAnswerBtn').onclick = () => { stopWebCall(); if (window.ProductoLive) window.ProductoLive.startLive('Answered call'); };
        document.getElementById('webCallMicBtn').onclick = () => { stopWebCall(); if (window.ProductoLive) window.ProductoLive.toggleMic(); };

        // Sync saved key to native prefs
        const k = localStorage.getItem('chronocoach_gemini_key') || '';
        if (k && window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) window.NativeBridge.saveGeminiKeyNative(k);

        renderAll();
        const params = new URLSearchParams(window.location.search || '');
        if (params.get('autoLive') === '1' && window.ProductoLive) {
            setTimeout(() => window.ProductoLive.startLive(params.get('callReason') || 'Morning check-in'), 300);
        }
        window.addEventListener('storage', renderAll);
    }

    window.ProductoCore = {
        TOOL_DECLARATIONS, executeTool,
        getProfile, saveProfile, addMemory, buildPersonalizationPrompt,
        getTasks, addTaskQuick, deleteTaskById, getWeeklyGoals, saveWeeklyGoals,
        getHealth, declareBreakDay, addRecallReminder, getRecalls, rescueMyDay,
        handleInput, setHeroText, setStatePill, showReceipt,
        openMenu, closeMenu, openTodoDialog, openAddTaskDialog, openWeeklyGoalsDialog,
        openAlarmsDialog, openSleepDialog, openSettingsDialog, triggerCallingBanner, renderAll, toast
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
