// ==========================================================================
// PRODUCTO AI — CORE ENGINE (Jarvis HUD · Offline-First · Calling · Memory)
// Zero Tiles · Zero Focus Sessions · Zero Score · Zero Bottom Tabs
// Friendly Tone by Default · Weekly Goals Sync · Recall Reminders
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
        SMART_ALARM: 'productometer_smart_alarm_enabled',
        STEPS_TODAY: 'productometer_steps_today',
        WARMUP_CARDIO: 'productometer_daily_warmup_cardio',
        HEALTH_PROFILE: 'productometer_health_profile',
        DIET_GOAL: 'productometer_diet_goal',
        RECALLS: 'producto_ai_recall_reminders_v1',
        PROFILE: 'producto_ai_personalization_v1',
        ENERGY: 'producto_ai_energy_checkin_v1',
        THEME: 'producto_ai_theme_v1'
    };

    const HEALTH_MIN_MINS = 15;
    const HEALTH_MIN_STEPS = 3000;

    let undoRegistry = {};
    let webCallTimer1 = null;
    let webCallTimer2 = null;

    // --- UTILITIES ---
    function getTodayKey() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function esc(str) {
        return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function readJSON(k, fb) {
        try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch (e) { return fb; }
    }

    function writeJSON(k, v) {
        try {
            localStorage.setItem(k, JSON.stringify(v));
            window.dispatchEvent(new Event('storage'));
        } catch (e) {}
    }

    function fmtMins12h(m) {
        const norm = ((Math.round(m) % 1440) + 1440) % 1440;
        const h24 = Math.floor(norm / 60);
        const min = norm % 60;
        const ap = h24 >= 12 ? 'PM' : 'AM';
        const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
        return `${h12}:${String(min).padStart(2, '0')} ${ap}`;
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
        setTimeout(() => el.remove(), 2900);
    }

    // --- PERSONALIZATION MEMORY (Friendly Tone Default) ---
    function getProfile() {
        const def = {
            name: '',
            tone: 'friend', // friend | balanced | strict | calm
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
        const health = getHealth();
        const sync = getWeeklySync();
        const recalls = getRecalls().filter(r => r.epoch > Date.now());
        const energy = readJSON(KEYS.ENERGY, {})[getTodayKey()] || 'not logged';
        const bio = (window.ProductoBrain && window.ProductoBrain.retrieveHealthBiometrics)
            ? window.ProductoBrain.retrieveHealthBiometrics()
            : { weight: 70, height: 175, goal: 'maintain' };

        const toneMap = {
            friend: 'Warm, friendly, supportive buddy tone — talk naturally like a close friend who genuinely wants the user to win. Keep replies short, lively, and human.',
            balanced: 'Balanced, clear, encouraging coach tone.',
            strict: 'Direct, no-excuses accountability coach tone.',
            calm: 'Calm, gentle, reassuring mentor tone.'
        };

        const taskLines = tasks.length
            ? tasks.slice(0, 12).map(t => `- ${fmtMins12h(t.startMin || 0)} ${t.title} [${t.completed ? 'DONE' : 'TODO'}]`).join('\n')
            : '- No tasks scheduled yet today.';
        const goalLines = sync.goals.length
            ? sync.goals.map(g => `- ${g.title} (${g.pct}% done, ${g.status})`).join('\n')
            : '- No weekly goals yet.';
        const ruleLines = p.customRules.length ? p.customRules.map(r => `- ${r}`).join('\n') : '- None yet.';
        const memLines = p.memories.length ? p.memories.slice(0, 12).map(m => `- ${m.text}`).join('\n') : '- None yet.';
        const recallLines = recalls.length ? recalls.slice(0, 6).map(r => `- ${r.text} (${r.label})`).join('\n') : '- None.';

        return `You are Producto AI (your name is strictly "Producto AI" / "Producto", NEVER Jarvis).
PERSONALITY: ${toneMap[p.tone] || toneMap.friend}
USER NAME: ${p.name || 'Friend'}
TODAY: ${new Date().toLocaleString()}
ROUTINE: Wake ${p.wakeup}, Bedtime ${p.bedtime}, Peak Hours ${p.peakHours}, Unplanned gap threshold ${p.gapThresholdMins}m
ENERGY TODAY: ${energy}
BIOMETRICS: ${bio.weight}kg, ${bio.height}cm, goal=${bio.goal}
HEALTH STATUS: ${health.gateStatus} (${health.steps} steps, ${health.workoutMins}m workout)
TODAY'S TASKS:\n${taskLines}
WEEKLY GOALS:\n${goalLines}
UPCOMING RECALL REMINDERS:\n${recallLines}
USER CUSTOM RULES:\n${ruleLines}
REMEMBERED PERSONAL FACTS:\n${memLines}

Use your tools whenever the user asks to add tasks, delete tasks, set recall reminders, set alarms, save memories/preferences, declare a break day, add weekly goals, open Health/To-Do/Alarms/Sleep/Settings, or disconnect live. Speak briefly and naturally.`;
    }

    // --- DOMAIN DATA ---
    function getTasks() {
        const key = KEYS.TASKS_PREFIX + getTodayKey();
        const list = readJSON(key, null);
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

    function getWeeklyGoals() {
        const g = readJSON(KEYS.WEEKLY_GOALS, []);
        return Array.isArray(g) ? g : [];
    }

    function saveWeeklyGoals(goals) { writeJSON(KEYS.WEEKLY_GOALS, goals); }

    function getWeeklySync() {
        const goals = getWeeklyGoals();
        const tasks = getTasks();
        let unscheduled = 0, behind = 0;
        const items = goals.map(g => {
            const target = Math.max(1, Number(g.targetHours || 5));
            const done = Number(g.doneHours || 0);
            const pct = Math.min(100, Math.round((done / target) * 100));
            const hasToday = tasks.some(t => t.linkedGoalId === g.id || (t.title || '').toLowerCase().includes((g.title || '').toLowerCase().split(' ')[0]));
            let status = 'SYNCED';
            if (pct < 100 && !hasToday) { status = 'UNSCHEDULED'; unscheduled++; }
            else if (pct < 40) { status = 'BEHIND'; behind++; }
            return Object.assign({}, g, { pct, status, hasToday });
        });
        return { goals: items, unscheduled, behind };
    }

    function getHealth() {
        const today = getTodayKey();
        let steps = parseInt(localStorage.getItem(KEYS.STEPS_TODAY) || '0', 10) || 0;
        try {
            if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
                const live = parseInt(window.NativeBridge.getStepCount(), 10) || 0;
                if (live > steps) steps = live;
            }
        } catch (e) {}
        const sMins = parseFloat(localStorage.getItem('productometer_health_session_mins') || '0') || 0;
        const aMins = parseFloat(localStorage.getItem('productometer_health_active_mins') || '0') || 0;
        const cardio = readJSON(KEYS.WARMUP_CARDIO, {});
        const cardioDone = !!(cardio && cardio[today] && cardio[today].done);
        const workoutMins = Math.round(Math.max(sMins, aMins, (cardio[today] && cardio[today].mins) || 0));
        const breaks = readJSON(KEYS.BREAK_DAYS, {});
        const breakToday = !!(breaks && breaks[today] && breaks[today].declared);
        const done = workoutMins >= HEALTH_MIN_MINS || steps >= HEALTH_MIN_STEPS || cardioDone;
        return { steps, workoutMins, cardioDone, breakToday, done, gateStatus: done ? 'DONE' : (breakToday ? 'BREAK' : 'PENDING') };
    }

    function getRecalls() {
        const arr = readJSON(KEYS.RECALLS, []);
        return Array.isArray(arr) ? arr : [];
    }

    function saveRecalls(arr) { writeJSON(KEYS.RECALLS, arr); }

    function addRecallReminder(text, epochMillis, label) {
        const id = 'recall_' + Date.now() + '_' + Math.floor(Math.random() * 999);
        const item = { id, text: String(text || 'Check-in').trim(), epoch: epochMillis, label: label || new Date(epochMillis).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) };
        const list = getRecalls();
        list.push(item);
        list.sort((a, b) => a.epoch - b.epoch);
        saveRecalls(list);
        if (window.NativeBridge && window.NativeBridge.scheduleProductoCall) {
            window.NativeBridge.scheduleProductoCall(id, 'Producto AI · Recall', item.text, 'recall', epochMillis);
        }
        return item;
    }

    function getSleep() {
        const today = getTodayKey();
        const naps = readJSON(KEYS.POWERNAPS, []).filter(n => n.dateKey === today);
        const napMins = naps.reduce((s, n) => s + (Number(n.minutes) || 0), 0);
        const log = readJSON(KEYS.SLEEP_LOG, {});
        const nightMins = Number(log[today] || 0);
        const p = getProfile();
        return {
            nightMins,
            napMins,
            totalMins: nightMins + napMins,
            naps,
            confirmed: nightMins > 0,
            bedtime: p.bedtime,
            wakeup: p.wakeup,
            targetMins: parseInt(localStorage.getItem(KEYS.TARGET_SLEEP) || '480', 10) || 480
        };
    }

    function getActiveNap() { return readJSON(KEYS.ACTIVE_NAP, null); }

    // --- UNPLANNED GAP DETECTOR ---
    function findUnplannedGaps() {
        const p = getProfile();
        const threshold = Math.max(60, Number(p.gapThresholdMins) || 120);
        const [wh, wm] = (p.wakeup || '06:30').split(':').map(Number);
        const [bh, bm] = (p.bedtime || '22:30').split(':').map(Number);
        const dayStart = Math.max(0, (wh || 6) * 60 + (wm || 30));
        const dayEnd = Math.min(1440, (bh || 22) * 60 + (bm || 30));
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

    // --- VERIFIED EXECUTION & HEALTH RESISTANCE ---
    function attemptToggleTask(taskId) {
        const tasks = getTasks();
        const task = tasks.find(t => t.id === taskId);
        if (!task) return { ok: false, msg: 'Task not found' };
        if (task.completed) {
            task.completed = false;
            saveTasks(tasks);
            renderAll();
            return { ok: true };
        }
        const health = getHealth();
        if (task.category === 'health' && !health.done && !health.breakToday) {
            openDialog('🛡️ Health Verification Required', `
                <div class="hud-list-card" style="border-color:rgba(255,179,0,0.45);">
                    <strong>Can't tick "${esc(task.title)}" yet!</strong>
                    <p style="font-size:0.78rem; color:var(--hud-muted); margin-top:6px;">
                        Log at least <strong>${HEALTH_MIN_MINS} min workout</strong> or <strong>${HEALTH_MIN_STEPS.toLocaleString()} steps</strong> in Health first — or declare today as a Break Day.
                    </p>
                </div>
                <div style="display:flex; flex-direction:column; gap:8px;">
                    <button type="button" class="hud-btn primary full" id="resOpenHealth"><i class="fa-solid fa-heart-pulse"></i> Open Health Section</button>
                    <button type="button" class="hud-btn full" id="resBreakDay">Declare Break Day Today</button>
                </div>
            `, (body) => {
                body.querySelector('#resOpenHealth').addEventListener('click', () => { window.location.href = './Features/Health_Tracker/index.html'; });
                body.querySelector('#resBreakDay').addEventListener('click', () => { declareBreakDay('Rest / recovery'); closeDialog(); });
            });
            return { ok: false, msg: 'Health proof required' };
        }
        task.completed = true;
        saveTasks(tasks);
        toast(`✓ Completed: ${task.title}`);
        renderAll();
        return { ok: true };
    }

    function declareBreakDay(reason) {
        const map = readJSON(KEYS.BREAK_DAYS, {});
        map[getTodayKey()] = { declared: true, reason: reason || 'Recovery day', at: Date.now() };
        writeJSON(KEYS.BREAK_DAYS, map);
        toast('🛌 Break Day declared for today');
        renderAll();
    }

    function addTaskQuick({ title, category, startMin, durationMins, reminder, linkedGoalId }) {
        const colorMap = { academics: '#00e5ff', health: '#00e676', skills: '#ffb300', other: '#38bdf8' };
        const dur = Math.max(5, Math.min(480, Number(durationMins) || 60));
        const s = Math.max(0, Math.min(1439, Number(startMin) || 540));
        const id = 'task_' + Date.now() + '_' + Math.floor(Math.random() * 999);
        const task = {
            id,
            title: String(title || 'Planned Task').trim(),
            category: category || 'other',
            color: colorMap[category] || '#00e5ff',
            startMin: s,
            durationMin: dur,
            durationMinutes: dur,
            timeDisplayStr: `${fmtMins12h(s)} - ${fmtMins12h(s + dur)}`,
            time: `${fmtMins12h(s)} - ${fmtMins12h(s + dur)}`,
            reminder: reminder !== false,
            linkedGoalId: linkedGoalId || null,
            completed: false
        };
        const tasks = getTasks();
        tasks.push(task);
        saveTasks(tasks);
        if (task.reminder) scheduleTaskAlarm(task);
        openPlanDrawer();
        renderAll();
        return task;
    }

    function deleteTaskById(id) {
        const tasks = getTasks();
        const filtered = tasks.filter(t => t.id !== id);
        if (filtered.length === tasks.length) return false;
        saveTasks(filtered);
        if (window.NativeBridge && window.NativeBridge.cancelAlarm) window.NativeBridge.cancelAlarm(id);
        renderAll();
        return true;
    }

    function scheduleTaskAlarm(task) {
        if (!task || !window.NativeBridge || !window.NativeBridge.scheduleAlarm) return;
        const now = new Date();
        const h = Math.floor((task.startMin || 0) / 60);
        const m = (task.startMin || 0) % 60;
        const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0);
        if (target.getTime() > Date.now()) {
            window.NativeBridge.scheduleAlarm(task.id, task.title, fmtMins12h(task.startMin || 0), target.getTime());
        }
    }

    // --- RESCUE MY DAY (Auto-Replan Remaining Tasks) ---
    function rescueMyDay() {
        const tasks = getTasks();
        const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
        const overdue = tasks.filter(t => !t.completed && (t.startMin || 0) < nowMin);
        if (overdue.length === 0) return 'You\'re right on track — no missed tasks to shift!';
        let cursor = Math.ceil((nowMin + 10) / 15) * 15;
        overdue.forEach(t => {
            t.startMin = cursor;
            const dur = Number(t.durationMinutes || t.durationMin) || 45;
            t.timeDisplayStr = `${fmtMins12h(cursor)} - ${fmtMins12h(cursor + dur)}`;
            t.time = t.timeDisplayStr;
            if (t.reminder) scheduleTaskAlarm(t);
            cursor += dur + 10;
        });
        saveTasks(tasks);
        openPlanDrawer();
        renderAll();
        return `Shifted ${overdue.length} unfinished task${overdue.length === 1 ? '' : 's'} into fresh slots starting at ${fmtMins12h(overdue[0].startMin)}. You've got this!`;
    }

    // --- SIMULATED / IN-APP CALLING BANNER (10s vibrate -> 10s alarm) ---
    function triggerCallingBanner(title, reason) {
        if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) {
            window.NativeBridge.triggerCallNow('call_' + Date.now(), title || 'Producto AI Calling', reason || 'Checking in', 'checkin');
            return;
        }
        const banner = document.getElementById('webCallBanner');
        const reasonEl = document.getElementById('webCallReason');
        const phaseEl = document.getElementById('webCallPhaseLabel');
        if (!banner) return;
        stopWebCall();
        reasonEl.textContent = reason || 'Checking in with you';
        phaseEl.textContent = 'Vibrating (0–10s)';
        banner.classList.add('open');
        if (navigator.vibrate) try { navigator.vibrate([400, 200, 400]); } catch (e) {}
        webCallTimer1 = setTimeout(() => {
            phaseEl.textContent = 'Alarm Ring (10–20s)';
            phaseEl.style.color = '#ff5252';
        }, 10000);
        webCallTimer2 = setTimeout(() => {
            stopWebCall();
            appendBotMsg(`📵 **Missed Call · Producto AI** — *${reason}*`);
        }, 20000);
    }

    function stopWebCall() {
        clearTimeout(webCallTimer1);
        clearTimeout(webCallTimer2);
        const banner = document.getElementById('webCallBanner');
        if (banner) banner.classList.remove('open');
        const phaseEl = document.getElementById('webCallPhaseLabel');
        if (phaseEl) phaseEl.style.color = 'var(--hud-amber)';
    }

    // --- UI RENDERERS ---
    function renderHeaderAndStrip() {
        const hasKey = !!(window.ProductoBrain && window.ProductoBrain.getGeminiApiKey && window.ProductoBrain.getGeminiApiKey());
        const dot = document.getElementById('hudStatusDot');
        const sub = document.getElementById('hudStatusText');
        const banner = document.getElementById('hudKeyBanner');
        if (banner) banner.style.display = hasKey ? 'none' : 'flex';
        if (dot) dot.className = 'hud-dot ' + (hasKey ? 'online' : 'offline');
        if (sub) sub.textContent = hasKey ? 'Gemini Ready · Say "connect live"' : 'Offline Ready · Add key for Live';

        const h = getHealth();
        const bar = document.getElementById('healthBarBtn');
        const lbl = document.getElementById('healthStatusLabel');
        const steps = document.getElementById('healthStepsLabel');
        const fill = document.getElementById('healthProgressFill');
        if (bar) bar.className = 'hud-health-bar ' + (h.done ? 'done' : (h.breakToday ? 'break' : 'pending'));
        if (lbl) lbl.textContent = h.done ? 'Health · Done ✓' : (h.breakToday ? 'Health · Break Day' : 'Health · Pending');
        if (steps) steps.textContent = `${h.steps.toLocaleString()} steps`;
        if (fill) fill.style.width = `${Math.min(100, Math.round((h.steps / HEALTH_MIN_STEPS) * 100))}%`;

        const todoCnt = document.getElementById('todoCountBadge');
        if (todoCnt) todoCnt.textContent = String(getTasks().filter(t => !t.completed).length);
    }

    function renderTimelineRibbon() {
        const ribbon = document.getElementById('timelineRibbon');
        const gapLbl = document.getElementById('timelineGapLabel');
        if (!ribbon) return;
        const { dayStart, dayEnd, gaps } = findUnplannedGaps();
        const span = Math.max(60, dayEnd - dayStart);
        const tasks = getTasks();
        const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

        let html = '';
        gaps.forEach(g => {
            const left = ((g.start - dayStart) / span) * 100;
            const width = (g.mins / span) * 100;
            html += `<div class="hud-tl-seg gap" style="left:${left}%;width:${width}%;" data-gap-start="${g.start}" data-gap-end="${g.end}" title="Unplanned gap: ${fmtDur(g.mins)}"></div>`;
        });
        tasks.forEach(t => {
            const s = Math.max(dayStart, Number(t.startMin) || 0);
            const e = Math.min(dayEnd, s + (Number(t.durationMinutes || t.durationMin) || 60));
            if (e <= s) return;
            const left = ((s - dayStart) / span) * 100;
            const width = Math.max(2, ((e - s) / span) * 100);
            html += `<div class="hud-tl-seg planned" style="left:${left}%;width:${width}%;background:${t.color || '#00e5ff'};opacity:${t.completed ? 0.35 : 0.9};" title="${esc(t.title)}"></div>`;
        });
        if (nowMin >= dayStart && nowMin <= dayEnd) {
            const nowLeft = ((nowMin - dayStart) / span) * 100;
            html += `<div class="hud-tl-now" style="left:${nowLeft}%;"></div>`;
        }
        ribbon.innerHTML = html;

        ribbon.querySelectorAll('.hud-tl-seg.gap').forEach(el => {
            el.addEventListener('click', () => {
                const s = parseInt(el.getAttribute('data-gap-start'), 10);
                const e = parseInt(el.getAttribute('data-gap-end'), 10);
                openGapPrompt(s, e);
            });
        });

        const health = getHealth();
        if (gapLbl) {
            if (getActiveNap() || health.breakToday) {
                gapLbl.textContent = health.breakToday ? 'Break Day · quiet' : 'Nap active · quiet';
                gapLbl.onclick = null;
            } else if (gaps.length > 0) {
                const g = gaps[0];
                gapLbl.textContent = `⚠ ${fmtDur(g.mins)} open (${fmtMins12h(g.start)})`;
                gapLbl.onclick = () => openGapPrompt(g.start, g.end);
            } else {
                gapLbl.textContent = 'Day synced ✓';
                gapLbl.onclick = null;
            }
        }
    }

    function openGapPrompt(startMin, endMin) {
        const dur = endMin - startMin;
        openDialog('⏳ Unplanned Gap Detected', `
            <div class="hud-list-card" style="border-color:rgba(255,179,0,0.45);">
                <strong>Why I checked in:</strong>
                <p style="font-size:0.78rem; color:var(--hud-muted); margin-top:4px;">
                    You have <strong>${fmtDur(dur)}</strong> unplanned from <strong>${fmtMins12h(startMin)}</strong> to <strong>${fmtMins12h(endMin)}</strong>.
                </p>
            </div>
            <div style="display:flex; flex-direction:column; gap:8px;">
                <button type="button" class="hud-btn primary full" id="gapPlanAdd"><i class="fa-solid fa-plus"></i> Add Task for This Slot</button>
                <button type="button" class="hud-btn full" id="gapPlanAI"><i class="fa-solid fa-wand-magic-sparkles"></i> Plan With Producto AI</button>
                <button type="button" class="hud-btn full" id="gapSkip">Leave It Free</button>
            </div>
        `, (body) => {
            body.querySelector('#gapPlanAdd').addEventListener('click', () => { closeDialog(); openAddTaskDialog(startMin); });
            body.querySelector('#gapPlanAI').addEventListener('click', () => {
                closeDialog();
                handleUserInput(`Help me plan my free gap from ${fmtMins12h(startMin)} to ${fmtMins12h(endMin)}`);
            });
            body.querySelector('#gapSkip').addEventListener('click', closeDialog);
        });
    }

    function renderAnimatedPlanList() {
        const box = document.getElementById('animatedPlanList');
        if (!box) return;
        const tasks = getTasks();
        if (tasks.length === 0) {
            box.innerHTML = `<div style="font-size:0.74rem; color:var(--hud-muted); padding:8px; text-align:center;">Nothing planned yet today — tap <strong>+</strong> or say <em>"plan my day"</em>!</div>`;
            return;
        }
        box.innerHTML = tasks.map((t, idx) => `
            <div class="hud-plan-item ${t.completed ? 'done' : ''}" style="border-left-color:${t.color || '#00e5ff'}; animation-delay:${Math.min(idx * 55, 350)}ms;" data-tid="${esc(t.id)}">
                <button type="button" class="hud-plan-check" data-chk="${esc(t.id)}" aria-label="Toggle task">${t.completed ? '<i class="fa-solid fa-check"></i>' : ''}</button>
                <span class="hud-plan-time">${fmtMins12h(t.startMin || 0)}</span>
                <span class="hud-plan-name">${esc(t.title)}</span>
                ${t.reminder !== false ? '<i class="fa-solid fa-bell" style="font-size:0.65rem;color:var(--hud-cyan);"></i>' : ''}
            </div>
        `).join('');
        box.querySelectorAll('[data-chk]').forEach(btn => {
            btn.addEventListener('click', (e) => { e.stopPropagation(); attemptToggleTask(btn.getAttribute('data-chk')); });
        });
        box.querySelectorAll('[data-tid]').forEach(row => {
            row.addEventListener('click', () => openTodoDialog());
        });
    }

    function openPlanDrawer() {
        const d = document.getElementById('planDrawer');
        if (d) d.classList.add('open');
        renderAnimatedPlanList();
    }

    function syncWidget() {
        if (!window.NativeBridge || !window.NativeBridge.updateWidgetData) return;
        const next = getTasks().find(t => !t.completed);
        const h = getHealth();
        const title = next ? `${next.title} (${fmtMins12h(next.startMin || 0)})` : 'Plan your day with Producto AI';
        const meta = `${h.steps.toLocaleString()} steps · ${getTasks().filter(t => !t.completed).length} pending`;
        window.NativeBridge.updateWidgetData(title, meta, h.gateStatus);
    }

    function renderAll() {
        renderHeaderAndStrip();
        renderTimelineRibbon();
        renderAnimatedPlanList();
        syncWidget();
    }

    // --- CHAT RENDERING ---
    function simpleMd(txt) {
        return esc(txt)
            .replace(/\[\[PRODUCTO_PLAN_CARD\]\]/g, '')
            .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^*]+)\*/g, '<em>$1</em>')
            .replace(/`([^`]+)`/g, '<code style="color:var(--hud-cyan);font-size:0.78rem;">$1</code>')
            .replace(/\n/g, '<br>');
    }

    function appendUserMsg(text) {
        const feed = document.getElementById('chatFeed');
        if (!feed) return;
        const el = document.createElement('div');
        el.className = 'hud-msg user';
        el.innerHTML = `<div class="hud-bubble">${esc(text)}</div>`;
        feed.appendChild(el);
        feed.scrollTop = feed.scrollHeight;
    }

    function appendBotMsg(mdText, showPlanBtn) {
        const feed = document.getElementById('chatFeed');
        if (!feed) return;
        const hasDraft = typeof mdText === 'string' && mdText.includes('[[PRODUCTO_PLAN_CARD]]');
        const el = document.createElement('div');
        el.className = 'hud-msg bot';
        const bubble = document.createElement('div');
        bubble.className = 'hud-bubble';
        bubble.innerHTML = simpleMd(mdText);

        if (hasDraft && window.ProductoBrain && window.ProductoBrain.getPendingPlan) {
            const plan = window.ProductoBrain.getPendingPlan();
            if (plan && Array.isArray(plan.blocks) && plan.blocks.length) {
                const card = document.createElement('div');
                card.className = 'hud-plan-card';
                card.innerHTML = `
                    <div style="font-size:0.74rem;font-weight:800;color:var(--hud-cyan);margin-bottom:6px;">🗓️ Draft Plan (${plan.blocks.length} items)</div>
                    ${plan.blocks.map(b => `<div style="font-size:0.72rem;padding:3px 0;border-bottom:1px solid var(--hud-line-soft);"><strong style="color:var(--hud-cyan);">${esc(b.timeDisplayStr || b.time || '')}</strong> · ${esc(b.title)}</div>`).join('')}
                    <div class="hud-plan-card-btns">
                        <button type="button" class="hud-btn primary" data-ap="1" style="flex:1;padding:6px 8px;font-size:0.72rem;">Apply + Alarms</button>
                        <button type="button" class="hud-btn" data-ap="0" style="padding:6px 8px;font-size:0.72rem;">Save Only</button>
                    </div>
                `;
                card.querySelectorAll('[data-ap]').forEach(b => {
                    b.addEventListener('click', () => {
                        const withAlarms = b.getAttribute('data-ap') === '1';
                        const res = window.ProductoBrain.applyPlanToDayPlanner(plan, withAlarms, plan.mode);
                        if (res && res.ok) {
                            card.innerHTML = `<div style="color:var(--hud-green);font-size:0.74rem;font-weight:700;">✓ Applied ${res.count} blocks to your day!</div>`;
                            openPlanDrawer();
                            renderAll();
                        }
                    });
                });
                bubble.appendChild(card);
            }
        }

        el.appendChild(bubble);
        const actions = document.createElement('div');
        actions.className = 'hud-msg-actions';
        const listen = document.createElement('button');
        listen.type = 'button';
        listen.className = 'hud-listen-btn';
        listen.innerHTML = '🔊 Listen';
        listen.addEventListener('click', () => { if (window.ProductoLive && window.ProductoLive.speak) window.ProductoLive.speak(mdText); });
        actions.appendChild(listen);
        if (showPlanBtn || hasDraft) {
            const showPlan = document.createElement('button');
            showPlan.type = 'button';
            showPlan.className = 'hud-listen-btn';
            showPlan.textContent = '📋 Show Plan List';
            showPlan.addEventListener('click', openPlanDrawer);
            actions.appendChild(showPlan);
        }
        el.appendChild(actions);
        feed.appendChild(el);
        feed.scrollTop = feed.scrollHeight;
    }

    function appendReceipt(text, undoFn) {
        const feed = document.getElementById('chatFeed');
        if (!feed) return;
        const uid = 'undo_' + Date.now() + '_' + Math.floor(Math.random() * 999);
        if (undoFn) undoRegistry[uid] = undoFn;
        const el = document.createElement('div');
        el.className = 'hud-receipt';
        el.innerHTML = `<span>${esc(text)}</span>${undoFn ? `<button type="button" class="hud-receipt-undo" data-u="${uid}">Undo</button>` : ''}`;
        if (undoFn) {
            el.querySelector('[data-u]').addEventListener('click', () => {
                if (undoRegistry[uid]) { undoRegistry[uid](); delete undoRegistry[uid]; }
                el.innerHTML = '<span style="color:var(--hud-muted);">↩ Undone</span>';
                renderAll();
            });
        }
        feed.appendChild(el);
        feed.scrollTop = feed.scrollHeight;
    }

    // --- OFFLINE-FIRST COMMAND ROUTER (0ms, Zero Quota!) ---
    function parseRelativeOrClockTime(text) {
        const s = text.toLowerCase();
        if (s.includes('half an hour') || s.includes('half hour')) {
            return { epoch: Date.now() + 30 * 60000, label: 'in 30m' };
        }
        const mIn = s.match(/(?:in|after)\s+(\d+)\s*(min|mins|minute|minutes|hr|hrs|hour|hours)/i);
        if (mIn) {
            const v = parseInt(mIn[1], 10);
            const mins = mIn[2].startsWith('h') ? v * 60 : v;
            return { epoch: Date.now() + mins * 60000, label: `in ${fmtDur(mins)}` };
        }
        const mAt = s.match(/at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
        if (mAt) {
            let h = parseInt(mAt[1], 10);
            const min = mAt[2] ? parseInt(mAt[2], 10) : 0;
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

    function handleUserInput(rawText, fromVoice) {
        const text = String(rawText || '').trim();
        if (!text) return;
        appendUserMsg(text);
        const low = text.toLowerCase();

        // 1. Explicit Gemini Live connect trigger!
        if (/\b(?:connect\s+live|go\s+live|talk\s+live|start\s+live(?:\s+conversation|\s+chat|\s+voice)?|open\s+live)\b/i.test(low)) {
            if (window.ProductoLive && window.ProductoLive.open) window.ProductoLive.open('On-demand Live conversation');
            return;
        }

        // 2. Direct voice/text navigation (100% offline!)
        if (/\b(?:open|go\s+to|show)\s+(?:the\s+)?health\b/i.test(low)) {
            appendReceipt('Opening Health Section...');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html'; }, 350);
            return;
        }
        if (/\b(?:show|open|view)\s+(?:my\s+)?(?:to[\s-]?do|tasks?|task\s+list)\b/i.test(low)) {
            openPlanDrawer();
            openTodoDialog();
            return;
        }
        if (/\b(?:open|go\s+to)\s+(?:the\s+)?planner\b/i.test(low)) {
            window.location.href = './Features/Day Planner/planner-index.html';
            return;
        }
        if (/\b(?:open|show)\s+(?:my\s+)?(?:alarms?|reminders?)\b/i.test(low)) { openAlarmsDialog(); return; }
        if (/\b(?:open|show)\s+(?:my\s+)?sleep\b/i.test(low)) { openSleepDialog(); return; }
        if (/\b(?:open|show)\s+(?:my\s+)?settings\b/i.test(low)) { openSettingsDialog(false); return; }
        if (/\b(?:show|open)\s+(?:my\s+)?weekly\s+(?:goals?|targets?|tasks?)\b/i.test(low)) { openWeeklyGoalsDialog(); return; }
        if (/\b(?:test\s+call|simulate\s+call)\b/i.test(low)) { triggerCallingBanner('Producto AI Calling', 'Test call · tap Mic or Answer Live!'); return; }

        // 3. Recall reminder ("recall me at 5 PM about assignment", "remind me in 20 min to drink water")
        if (/\b(?:recall\s+me|remind\s+me|set\s+alarm\s+for)\b/i.test(low)) {
            const when = parseRelativeOrClockTime(text);
            if (when) {
                const topic = text
                    .replace(/^(?:please\s+)?(?:recall\s+me|remind\s+me|set\s+alarm(?:\s+for)?)\s*/i, '')
                    .replace(/(?:in|after)\s+\d+\s*(?:min|mins|minute|minutes|hr|hrs|hour|hours)/i, '')
                    .replace(/at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?/i, '')
                    .replace(/\btomorrow\b|\bhalf\s+(?:an\s+)?hour\b/gi, '')
                    .replace(/^(?:to|about|for)\s+/i, '')
                    .trim() || 'Reminder';
                const item = addRecallReminder(topic, when.epoch, when.label);
                appendReceipt(`⏰ Will call you ${when.label}: "${item.text}"`, () => {
                    saveRecalls(getRecalls().filter(r => r.id !== item.id));
                    if (window.NativeBridge && window.NativeBridge.cancelAlarm) window.NativeBridge.cancelAlarm(item.id);
                });
                const reply = `Got it friend! I'll call you **${when.label}** about **${item.text}**.`;
                appendBotMsg(reply);
                if (fromVoice && window.ProductoLive) window.ProductoLive.speak(reply);
                return;
            }
        }

        // 4. Personalization memory capture ("call me Harsh", "remember that I study at 6 AM")
        const nameMatch = text.match(/^(?:call\s+me|my\s+name\s+is)\s+([a-zA-Z ]{2,24})$/i);
        if (nameMatch) {
            const p = getProfile();
            p.name = nameMatch[1].trim();
            saveProfile(p);
            const r = `Nice to meet you, **${p.name}**! I'll remember that everywhere.`;
            appendReceipt(`👤 Saved name: ${p.name}`);
            appendBotMsg(r);
            if (fromVoice && window.ProductoLive) window.ProductoLive.speak(r);
            return;
        }
        const remMatch = text.match(/^remember(?:\s+that)?\s+(.+)/i);
        if (remMatch) {
            addMemory(remMatch[1].trim());
            appendReceipt(`🧠 Remembered: "${remMatch[1].trim()}"`);
            appendBotMsg(`Saved in my memory! I'll keep that in mind every time we talk or connect live.`);
            return;
        }

        // 5. Quick Energy Check-in
        if (/\b(?:i'?m\s+tired|low\s+energy|exhausted)\b/i.test(low)) {
            const map = readJSON(KEYS.ENERGY, {}); map[getTodayKey()] = 'Low'; writeJSON(KEYS.ENERGY, map);
            appendReceipt('⚡ Energy logged: Low');
            appendBotMsg('Got you — logged **Low energy**. Want a quick 20m powernap or lighter tasks for the next block?');
            return;
        }
        if (/\b(?:high\s+energy|feeling\s+great|pumped)\b/i.test(low)) {
            const map = readJSON(KEYS.ENERGY, {}); map[getTodayKey()] = 'High'; writeJSON(KEYS.ENERGY, map);
            appendReceipt('🔥 Energy logged: High');
            appendBotMsg('Love that energy! Great time to knock out your hardest weekly-goal task.');
            return;
        }

        // 6. Break Day / Rescue Day
        if (/\b(?:declare\s+)?break\s+day\b/i.test(low)) {
            declareBreakDay('Declared via chat');
            appendReceipt('🛌 Today marked as Break Day');
            appendBotMsg('Rest is productive too. I\'ve marked today as your **Break Day** and silenced gap alerts.');
            return;
        }
        if (/\brescue\s+(?:my\s+)?day\b|\breplan\s+(?:the\s+)?rest\b|\breplan\s+remaining\b/i.test(low)) {
            const msg = rescueMyDay();
            appendReceipt('🔄 Schedule rescued');
            appendBotMsg(msg, true);
            return;
        }

        // 7. Weekly goal quick add
        const wgMatch = text.match(/add\s+weekly\s+goal\s+(.+)/i);
        if (wgMatch) {
            const title = wgMatch[1].trim();
            const list = getWeeklyGoals();
            const g = { id: 'wg_' + Date.now(), title, targetHours: 5, doneHours: 0 };
            list.push(g);
            saveWeeklyGoals(list);
            appendReceipt(`🏆 Weekly Goal added: ${title}`, () => saveWeeklyGoals(getWeeklyGoals().filter(x => x.id !== g.id)));
            appendBotMsg(`Added **${title}** to your weekly goals! Want me to slot a session for it today?`);
            return;
        }

        // 8. Expand animated plan list on planning intent
        const isPlan = /plan\s+(?:my\s+)?(?:day|tomorrow|today|gap)|schedule|add\s+task/i.test(low);
        if (isPlan) openPlanDrawer();

        // 9. Send to ProductoBrain (offline actions + Gemini REST planning)
        if (!window.ProductoBrain || !window.ProductoBrain.findBestMatch) {
            appendBotMsg('Still warming up — try again in a second!');
            return;
        }
        const feed = document.getElementById('chatFeed');
        const typing = document.createElement('div');
        typing.className = 'hud-msg bot';
        typing.innerHTML = `<div class="hud-bubble" style="color:var(--hud-cyan);">Thinking...</div>`;
        feed.appendChild(typing);
        feed.scrollTop = feed.scrollHeight;

        const out = window.ProductoBrain.findBestMatch(text, 'auto');
        if (out && typeof out.then === 'function') {
            out.then(reply => {
                typing.remove();
                appendBotMsg(reply, isPlan);
                renderAll();
                if (fromVoice && window.ProductoLive) window.ProductoLive.speak(reply);
            }).catch(() => {
                typing.innerHTML = `<div class="hud-bubble">Couldn't reach Gemini right now — offline commands like <em>"open health"</em>, <em>"show to-do"</em>, and <em>"recall me in 15 min"</em> still work!</div>`;
            });
        } else {
            typing.remove();
            appendBotMsg(out, isPlan);
            renderAll();
            if (fromVoice && window.ProductoLive) window.ProductoLive.speak(out);
        }
    }

    // --- DIALOG SYSTEM ---
    function openDialog(title, html, onMount) {
        const bd = document.getElementById('hudModalBackdrop');
        const t = document.getElementById('hudModalTitle');
        const b = document.getElementById('hudModalBody');
        if (!bd || !t || !b) return;
        t.textContent = title;
        b.innerHTML = html;
        bd.classList.add('open');
        if (onMount) onMount(b);
    }

    function closeDialog() {
        const bd = document.getElementById('hudModalBackdrop');
        if (bd) bd.classList.remove('open');
    }

    // 1. Add Task Dialog (Jarvis HUD Style · Alarm/Reminder Toggle · NO Focus Field)
    function openAddTaskDialog(prefillStartMin) {
        const goals = getWeeklyGoals();
        const defMin = typeof prefillStartMin === 'number' ? prefillStartMin : ((new Date().getHours() + 1) % 24) * 60;
        const defStr = `${String(Math.floor(defMin / 60)).padStart(2, '0')}:${String(defMin % 60).padStart(2, '0')}`;
        openDialog('➕ Add Planned Task', `
            <div class="hud-field"><label>Task Title</label><input id="atTitle" class="hud-field-input" placeholder="e.g., Physics Ch 4 Revision" /></div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Category</label>
                    <select id="atCat" class="hud-field-select">
                        <option value="academics">Study / Work</option>
                        <option value="health">Health (Mandatory)</option>
                        <option value="skills">Skills</option>
                        <option value="other">Other</option>
                    </select>
                </div>
                <div class="hud-field"><label>Start Time</label><input id="atTime" type="time" class="hud-field-input" value="${defStr}" /></div>
            </div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Duration (mins)</label><input id="atDur" type="number" class="hud-field-input" value="60" min="5" max="480" /></div>
                <div class="hud-field"><label>Weekly Goal</label>
                    <select id="atGoal" class="hud-field-select">
                        <option value="">None</option>
                        ${goals.map(g => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('')}
                    </select>
                </div>
            </div>
            <label class="hud-check-row"><input id="atReminder" type="checkbox" checked /><span>🔔 Remind &amp; call me at start time (device alarm)</span></label>
            <button type="button" class="hud-btn primary full" id="atSaveBtn">Save to Today's Plan</button>
        `, (body) => {
            body.querySelector('#atSaveBtn').addEventListener('click', () => {
                const title = body.querySelector('#atTitle').value.trim();
                if (!title) { toast('Enter a task title'); return; }
                const [h, m] = (body.querySelector('#atTime').value || '09:00').split(':').map(Number);
                const t = addTaskQuick({
                    title,
                    category: body.querySelector('#atCat').value,
                    startMin: h * 60 + m,
                    durationMins: parseInt(body.querySelector('#atDur').value, 10) || 60,
                    reminder: body.querySelector('#atReminder').checked,
                    linkedGoalId: body.querySelector('#atGoal').value || null
                });
                closeDialog();
                appendReceipt(`Added: ${t.title} (${fmtMins12h(t.startMin)})`, () => deleteTaskById(t.id));
            });
        });
    }

    // 2. To-Do List Dialog
    function openTodoDialog() {
        const tasks = getTasks();
        openDialog('📋 Today\'s To-Do List', `
            <div style="display:flex; gap:8px; margin-bottom:10px;">
                <button type="button" class="hud-btn primary" id="tdAddBtn" style="flex:1;"><i class="fa-solid fa-plus"></i> Add Task</button>
                <button type="button" class="hud-btn" id="tdOpenPlanner">Full Planner</button>
            </div>
            ${tasks.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--hud-muted);">No tasks planned today yet.</div>' :
                tasks.map(t => `
                    <div class="hud-list-card" style="display:flex;align-items:center;gap:10px;">
                        <button type="button" class="hud-plan-check" data-td-chk="${esc(t.id)}" style="${t.completed ? 'border-color:var(--hud-green);background:rgba(0,230,118,0.16);' : ''}">${t.completed ? '<i class="fa-solid fa-check"></i>' : ''}</button>
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:0.8rem;font-weight:700;${t.completed ? 'text-decoration:line-through;opacity:0.55;' : ''}">${esc(t.title)}</div>
                            <div style="font-size:0.68rem;color:var(--hud-muted);">${fmtMins12h(t.startMin || 0)} · ${t.durationMinutes || 60}m ${t.reminder !== false ? '· 🔔 Alarm' : ''}</div>
                        </div>
                        <button type="button" class="hud-icon-btn" data-td-del="${esc(t.id)}" style="width:28px;height:28px;color:var(--hud-red);"><i class="fa-solid fa-trash"></i></button>
                    </div>
                `).join('')}
        `, (body) => {
            body.querySelector('#tdAddBtn').addEventListener('click', () => { closeDialog(); openAddTaskDialog(); });
            body.querySelector('#tdOpenPlanner').addEventListener('click', () => { window.location.href = './Features/Day Planner/planner-index.html'; });
            body.querySelectorAll('[data-td-chk]').forEach(b => b.addEventListener('click', () => { attemptToggleTask(b.getAttribute('data-td-chk')); openTodoDialog(); }));
            body.querySelectorAll('[data-td-del]').forEach(b => b.addEventListener('click', () => { deleteTaskById(b.getAttribute('data-td-del')); openTodoDialog(); }));
        });
    }

    // 3. Weekly Goals Dialog
    function openWeeklyGoalsDialog() {
        const sync = getWeeklySync();
        openDialog('🏆 Weekly Goals & Sync', `
            <div class="hud-field"><label>New Weekly Goal</label>
                <div style="display:flex;gap:6px;">
                    <input id="wgTitle" class="hud-field-input" placeholder="e.g., Finish Physics Unit 4" />
                    <input id="wgHours" type="number" class="hud-field-input" value="5" min="1" max="60" style="width:68px;" />
                    <button type="button" class="hud-btn primary" id="wgAddBtn">Add</button>
                </div>
            </div>
            ${sync.goals.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--hud-muted);">Add weekly targets so Producto AI keeps daily plans synced.</div>' :
                sync.goals.map(g => `
                    <div class="hud-list-card">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                            <strong style="font-size:0.8rem;">${esc(g.title)}</strong>
                            <span style="font-size:0.65rem;font-weight:800;color:${g.status === 'SYNCED' ? 'var(--hud-green)' : 'var(--hud-amber)'};">${g.status}</span>
                        </div>
                        <div class="hud-progress-track" style="margin:6px 0;"><div class="hud-progress-fill" style="width:${g.pct}%;"></div></div>
                        <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.68rem;color:var(--hud-muted);">
                            <span>${Number(g.doneHours || 0)} / ${g.targetHours}h</span>
                            <div style="display:flex;gap:6px;">
                                <button type="button" class="hud-listen-btn" data-wg-plus="${esc(g.id)}">+1h</button>
                                <button type="button" class="hud-listen-btn" data-wg-del="${esc(g.id)}" style="color:var(--hud-red);">Delete</button>
                            </div>
                        </div>
                    </div>
                `).join('')}
        `, (body) => {
            body.querySelector('#wgAddBtn').addEventListener('click', () => {
                const title = body.querySelector('#wgTitle').value.trim();
                const hrs = Math.max(1, Number(body.querySelector('#wgHours').value) || 5);
                if (!title) return;
                const list = getWeeklyGoals();
                list.push({ id: 'wg_' + Date.now(), title, targetHours: hrs, doneHours: 0 });
                saveWeeklyGoals(list);
                openWeeklyGoalsDialog();
            });
            body.querySelectorAll('[data-wg-plus]').forEach(b => b.addEventListener('click', () => {
                const list = getWeeklyGoals();
                const g = list.find(x => x.id === b.getAttribute('data-wg-plus'));
                if (g) g.doneHours = Math.min(g.targetHours, (Number(g.doneHours) || 0) + 1);
                saveWeeklyGoals(list);
                openWeeklyGoalsDialog();
            }));
            body.querySelectorAll('[data-wg-del]').forEach(b => b.addEventListener('click', () => {
                saveWeeklyGoals(getWeeklyGoals().filter(x => x.id !== b.getAttribute('data-wg-del')));
                openWeeklyGoalsDialog();
            }));
        });
    }

    // 4. Alarms & Recall Reminders Dialog
    function openAlarmsDialog() {
        const p = getProfile();
        const recalls = getRecalls().filter(r => r.epoch > Date.now() - 60000);
        const taskAlarms = getTasks().filter(t => t.reminder !== false);
        openDialog('⏰ Alarms & Recall Reminders', `
            <div class="hud-list-card">
                <div class="hud-row-2">
                    <div class="hud-field" style="margin:0;"><label>Morning Wakeup</label><input id="alWake" type="time" class="hud-field-input" value="${esc(p.wakeup)}" /></div>
                    <div class="hud-field" style="margin:0;"><label>Bedtime Call</label><input id="alBed" type="time" class="hud-field-input" value="${esc(p.bedtime)}" /></div>
                </div>
                <div style="display:flex;gap:6px;margin-top:8px;">
                    <button type="button" class="hud-btn primary" id="alSaveTimes" style="flex:1;">Save Schedule</button>
                    <button type="button" class="hud-btn" id="alTestWake">Test Alarm</button>
                    <button type="button" class="hud-btn" id="alTestCall">Test Call</button>
                </div>
            </div>
            <div class="hud-list-card">
                <label style="font-size:0.68rem;color:var(--hud-cyan);font-weight:800;">ADD RECALL REMINDER (Producto Calls You)</label>
                <div style="display:flex;gap:6px;margin-top:6px;">
                    <input id="rcText" class="hud-field-input" placeholder="e.g., Submit form" style="flex:1;" />
                    <input id="rcTime" type="time" class="hud-field-input" style="width:105px;" />
                    <button type="button" class="hud-btn primary" id="rcAddBtn">Set</button>
                </div>
            </div>
            ${recalls.map(r => `<div class="hud-list-card" style="display:flex;justify-content:space-between;align-items:center;"><div><strong style="font-size:0.78rem;">${esc(r.text)}</strong><div style="font-size:0.66rem;color:var(--hud-cyan);">${esc(r.label)}</div></div><button type="button" class="hud-listen-btn" data-rc-del="${esc(r.id)}" style="color:var(--hud-red);">✕</button></div>`).join('')}
            ${taskAlarms.map(t => `<div class="hud-list-card" style="display:flex;justify-content:space-between;font-size:0.76rem;"><span>${esc(t.title)}</span><span style="color:var(--hud-muted);">${fmtMins12h(t.startMin || 0)}</span></div>`).join('')}
        `, (body) => {
            body.querySelector('#alSaveTimes').addEventListener('click', () => {
                const prof = getProfile();
                prof.wakeup = body.querySelector('#alWake').value || '06:30';
                prof.bedtime = body.querySelector('#alBed').value || '22:30';
                saveProfile(prof);
                toast('✓ Wakeup & bedtime schedule updated');
            });
            body.querySelector('#alTestWake').addEventListener('click', () => {
                closeDialog();
                if (window.NativeBridge && window.NativeBridge.isAvailable && window.NativeBridge.isAvailable()) window.NativeBridge.openMorningAlarmTest();
                else toast('Morning alarm screen runs natively on Android!');
            });
            body.querySelector('#alTestCall').addEventListener('click', () => {
                closeDialog();
                triggerCallingBanner('Producto AI Calling', 'Test call — 10s vibrate, then 10s alarm!');
            });
            body.querySelector('#rcAddBtn').addEventListener('click', () => {
                const txt = body.querySelector('#rcText').value.trim();
                const tm = body.querySelector('#rcTime').value;
                if (!txt || !tm) { toast('Enter message & time'); return; }
                const [h, m] = tm.split(':').map(Number);
                const d = new Date(); d.setHours(h, m, 0, 0);
                if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
                addRecallReminder(txt, d.getTime(), fmtMins12h(h * 60 + m));
                openAlarmsDialog();
            });
            body.querySelectorAll('[data-rc-del]').forEach(b => b.addEventListener('click', () => {
                const id = b.getAttribute('data-rc-del');
                saveRecalls(getRecalls().filter(x => x.id !== id));
                if (window.NativeBridge && window.NativeBridge.cancelAlarm) window.NativeBridge.cancelAlarm(id);
                openAlarmsDialog();
            }));
        });
    }

    // 5. Sleep & Powernap Dialog
    function openSleepDialog() {
        const s = getSleep();
        openDialog('🌙 Sleep & Powernaps', `
            <div class="hud-list-card">
                <div style="font-size:1.1rem;font-weight:800;color:var(--hud-cyan);">${s.confirmed || s.napMins > 0 ? fmtDur(s.totalMins) : '--'} <small style="color:var(--hud-muted);">/ ${fmtDur(s.targetMins)}</small></div>
                <div style="font-size:0.72rem;color:var(--hud-muted);margin-top:4px;">Bedtime ${fmt24to12(s.bedtime)} → Wake ${fmt24to12(s.wakeup)}</div>
            </div>
            <div class="hud-field"><label>Log Last Night's Sleep (hours)</label>
                <div style="display:flex;gap:6px;">
                    <input id="slHrs" type="number" step="0.5" min="0" max="16" class="hud-field-input" value="${s.nightMins ? (s.nightMins / 60).toFixed(1) : '7.5'}" />
                    <button type="button" class="hud-btn primary" id="slLogBtn">Log</button>
                </div>
            </div>
            <div class="hud-field"><label>Start Powernap (alarm set automatically)</label>
                <div style="display:flex;gap:6px;">
                    <input id="napCustom" type="number" min="5" max="120" value="20" class="hud-field-input" />
                    <button type="button" class="hud-btn primary" id="napStartBtn">Start Nap</button>
                </div>
            </div>
        `, (body) => {
            body.querySelector('#slLogBtn').addEventListener('click', () => {
                const hrs = parseFloat(body.querySelector('#slHrs').value);
                if (!isNaN(hrs) && hrs > 0) {
                    const log = readJSON(KEYS.SLEEP_LOG, {});
                    log[getTodayKey()] = Math.round(hrs * 60);
                    writeJSON(KEYS.SLEEP_LOG, log);
                    toast(`Logged ${hrs}h sleep`);
                    openSleepDialog();
                }
            });
            body.querySelector('#napStartBtn').addEventListener('click', () => {
                const mins = Math.max(5, Math.min(120, parseInt(body.querySelector('#napCustom').value, 10) || 20));
                const end = Date.now() + mins * 60000;
                writeJSON(KEYS.ACTIVE_NAP, { minutes: mins, endEpoch: end });
                const list = readJSON(KEYS.POWERNAPS, []);
                list.push({ dateKey: getTodayKey(), minutes: mins, at: Date.now() });
                writeJSON(KEYS.POWERNAPS, list);
                if (window.NativeBridge && window.NativeBridge.scheduleProductoCall) {
                    window.NativeBridge.scheduleProductoCall('nap_' + Date.now(), 'Producto AI · Powernap Over', `Your ${mins}-minute powernap is done!`, 'nap', end);
                }
                closeDialog();
                toast(`💤 ${mins}m powernap started — alarm set!`);
                renderAll();
            });
        });
    }

    // 6. Quick Action Sheet
    function openQuickSheet() {
        openDialog('⚡ Quick Actions', `
            <div class="hud-quick-grid">
                <button type="button" class="hud-quick-tile" id="qsAddTask"><i class="fa-solid fa-plus"></i><strong>Add Task</strong><span>With alarm toggle</span></button>
                <button type="button" class="hud-quick-tile" id="qsTodo"><i class="fa-solid fa-list-check"></i><strong>To-Do List</strong><span>Verify &amp; manage</span></button>
                <button type="button" class="hud-quick-tile" id="qsHealth"><i class="fa-solid fa-heart-pulse"></i><strong>Health</strong><span>Workouts &amp; steps</span></button>
                <button type="button" class="hud-quick-tile" id="qsGoals"><i class="fa-solid fa-bullseye"></i><strong>Weekly Goals</strong><span>Sync with today</span></button>
                <button type="button" class="hud-quick-tile" id="qsAlarms"><i class="fa-solid fa-bell"></i><strong>Alarms &amp; Recalls</strong><span>Wakeup + calling</span></button>
                <button type="button" class="hud-quick-tile" id="qsSleep"><i class="fa-solid fa-moon"></i><strong>Sleep &amp; Nap</strong><span>Bedtime &amp; powernap</span></button>
                <button type="button" class="hud-quick-tile" id="qsRescue"><i class="fa-solid fa-rotate"></i><strong>Rescue My Day</strong><span>Shift missed tasks</span></button>
                <button type="button" class="hud-quick-tile" id="qsBreak"><i class="fa-solid fa-bed"></i><strong>Break Day</strong><span>Toggle recovery day</span></button>
            </div>
        `, (body) => {
            body.querySelector('#qsAddTask').onclick = () => { closeDialog(); openAddTaskDialog(); };
            body.querySelector('#qsTodo').onclick = () => { closeDialog(); openTodoDialog(); };
            body.querySelector('#qsHealth').onclick = () => { window.location.href = './Features/Health_Tracker/index.html'; };
            body.querySelector('#qsGoals').onclick = () => { closeDialog(); openWeeklyGoalsDialog(); };
            body.querySelector('#qsAlarms').onclick = () => { closeDialog(); openAlarmsDialog(); };
            body.querySelector('#qsSleep').onclick = () => { closeDialog(); openSleepDialog(); };
            body.querySelector('#qsRescue').onclick = () => { closeDialog(); handleUserInput('Rescue my day'); };
            body.querySelector('#qsBreak').onclick = () => { closeDialog(); declareBreakDay('Recovery day'); };
        });
    }

    // 7. Settings & Personalize Producto Dialog
    function openSettingsDialog(focusKey) {
        const p = getProfile();
        const curKey = (window.ProductoBrain && window.ProductoBrain.getGeminiApiKey) ? window.ProductoBrain.getGeminiApiKey() : (localStorage.getItem('chronocoach_gemini_key') || '');
        const bio = readJSON(KEYS.HEALTH_PROFILE, { weight: 70, height: 175 });

        openDialog('⚙️ Settings & Personalize Producto', `
            <div class="hud-list-card">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <strong style="font-size:0.74rem;color:var(--hud-cyan);">🔑 GOOGLE GEMINI API KEY</strong>
                    <span id="setKeyBadge" style="font-size:0.68rem;color:${curKey ? 'var(--hud-green)' : 'var(--hud-amber)'};">${curKey ? 'Saved ✓' : 'Not set'}</span>
                </div>
                <div style="display:flex;gap:6px;margin-bottom:6px;">
                    <input id="setGemKey" type="password" class="hud-field-input" value="${esc(curKey)}" placeholder="Paste AIza... key" autocomplete="off" />
                    <button type="button" class="hud-btn" id="setShowKey">Show</button>
                    <button type="button" class="hud-btn danger" id="setClearKey">Clear</button>
                </div>
                <button type="button" class="hud-btn primary full" id="setPasteKey">🔑 Insert / Paste Gemini API Key</button>
                <div style="font-size:0.66rem;color:var(--hud-muted);margin-top:6px;">Stored ONLY on your device. Powers Gemini Live, Charon male voice, planning &amp; smart replies.</div>
            </div>

            <div class="hud-list-card">
                <strong style="font-size:0.74rem;color:var(--hud-cyan);display:block;margin-bottom:8px;">🧠 PERSONALIZE PRODUCTO</strong>
                <div class="hud-row-2">
                    <div class="hud-field"><label>Your Name</label><input id="setName" class="hud-field-input" value="${esc(p.name)}" placeholder="e.g., Harsh" /></div>
                    <div class="hud-field"><label>AI Tone</label>
                        <select id="setTone" class="hud-field-select">
                            <option value="friend" ${p.tone === 'friend' ? 'selected' : ''}>Friend (Default)</option>
                            <option value="balanced" ${p.tone === 'balanced' ? 'selected' : ''}>Balanced Coach</option>
                            <option value="strict" ${p.tone === 'strict' ? 'selected' : ''}>Strict Accountability</option>
                            <option value="calm" ${p.tone === 'calm' ? 'selected' : ''}>Calm Mentor</option>
                        </select>
                    </div>
                </div>
                <div class="hud-row-2">
                    <div class="hud-field"><label>Wake-Up Alarm</label><input id="setWake" type="time" class="hud-field-input" value="${esc(p.wakeup)}" /></div>
                    <div class="hud-field"><label>Bedtime Summary</label><input id="setBed" type="time" class="hud-field-input" value="${esc(p.bedtime)}" /></div>
                </div>
                <div class="hud-row-2">
                    <div class="hud-field"><label>Peak Focus Hours</label><input id="setPeak" class="hud-field-input" value="${esc(p.peakHours)}" /></div>
                    <div class="hud-field"><label>Gap Alert</label>
                        <select id="setGap" class="hud-field-select">
                            <option value="120" ${Number(p.gapThresholdMins) === 120 ? 'selected' : ''}>2 hours free</option>
                            <option value="180" ${Number(p.gapThresholdMins) === 180 ? 'selected' : ''}>3 hours free</option>
                        </select>
                    </div>
                </div>
                <div class="hud-row-2">
                    <div class="hud-field"><label>Weight (kg)</label><input id="setWeight" type="number" class="hud-field-input" value="${esc(bio.weight || 70)}" /></div>
                    <div class="hud-field"><label>Height (cm)</label><input id="setHeight" type="number" class="hud-field-input" value="${esc(bio.height || 175)}" /></div>
                </div>
                <div class="hud-field"><label>Custom Rules (one per line)</label>
                    <textarea id="setRules" rows="2" class="hud-field-textarea" placeholder="e.g., Never schedule study after 9 PM">${esc(p.customRules.join('\n'))}</textarea>
                </div>
                <div class="hud-field"><label>Remembered Facts (${p.memories.length})</label>
                    <div id="setMemList" style="font-size:0.72rem;color:var(--hud-muted);">
                        ${p.memories.length === 0 ? 'Tell Producto "remember that..." anytime!' : p.memories.map(m => `<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--hud-line-soft);"><span>${esc(m.text)}</span><button type="button" class="hud-listen-btn" data-mem-del="${esc(m.id)}" style="color:var(--hud-red);">✕</button></div>`).join('')}
                    </div>
                </div>
            </div>

            <div style="display:flex;gap:8px;">
                <button type="button" class="hud-btn primary" id="setSaveAll" style="flex:1;">Save Settings</button>
                <button type="button" class="hud-btn" id="setBackupBtn">Backup JSON</button>
            </div>
        `, (body) => {
            const keyInp = body.querySelector('#setGemKey');
            if (focusKey && keyInp) setTimeout(() => keyInp.focus(), 120);

            body.querySelector('#setShowKey').onclick = () => {
                const isPwd = keyInp.type === 'password';
                keyInp.type = isPwd ? 'text' : 'password';
                body.querySelector('#setShowKey').textContent = isPwd ? 'Hide' : 'Show';
            };
            body.querySelector('#setClearKey').onclick = () => {
                keyInp.value = '';
                localStorage.setItem('chronocoach_gemini_key', '');
                if (window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) window.NativeBridge.saveGeminiKeyNative('');
                body.querySelector('#setKeyBadge').textContent = 'Cleared';
                renderAll();
            };
            body.querySelector('#setPasteKey').onclick = async () => {
                try {
                    const clip = await navigator.clipboard.readText();
                    if (clip && clip.trim()) { keyInp.value = clip.trim(); toast('Pasted key — tap Save Settings!'); }
                    else toast('Clipboard empty — paste into the box');
                } catch (e) { keyInp.focus(); toast('Paste your key into the input box'); }
            };
            body.querySelectorAll('[data-mem-del]').forEach(btn => {
                btn.onclick = () => {
                    const prof = getProfile();
                    prof.memories = prof.memories.filter(m => m.id !== btn.getAttribute('data-mem-del'));
                    saveProfile(prof);
                    openSettingsDialog(false);
                };
            });
            body.querySelector('#setBackupBtn').onclick = () => {
                const dump = {
                    profile: getProfile(),
                    weeklyGoals: getWeeklyGoals(),
                    recalls: getRecalls(),
                    todayTasks: getTasks(),
                    exportedAt: new Date().toISOString()
                };
                const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = 'producto_ai_backup.json';
                a.click();
                toast('Backup saved (API key excluded)');
            };
            body.querySelector('#setSaveAll').onclick = () => {
                const k = keyInp.value.trim();
                if (window.ProductoBrain && window.ProductoBrain.setCloudConfig) {
                    window.ProductoBrain.setCloudConfig(localStorage.getItem('chronocoach_cf_url') || '', k, 'gemini-2.5-flash');
                } else {
                    localStorage.setItem('chronocoach_gemini_key', k);
                }
                if (window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) window.NativeBridge.saveGeminiKeyNative(k);

                const prof = getProfile();
                prof.name = body.querySelector('#setName').value.trim();
                prof.tone = body.querySelector('#setTone').value;
                prof.wakeup = body.querySelector('#setWake').value || '06:30';
                prof.bedtime = body.querySelector('#setBed').value || '22:30';
                prof.peakHours = body.querySelector('#setPeak').value.trim() || '07:00 - 11:00';
                prof.gapThresholdMins = parseInt(body.querySelector('#setGap').value, 10) || 120;
                prof.customRules = body.querySelector('#setRules').value.split('\n').map(s => s.trim()).filter(Boolean);
                saveProfile(prof);

                const bioObj = readJSON(KEYS.HEALTH_PROFILE, {});
                bioObj.weight = parseFloat(body.querySelector('#setWeight').value) || 70;
                bioObj.height = parseFloat(body.querySelector('#setHeight').value) || 175;
                writeJSON(KEYS.HEALTH_PROFILE, bioObj);

                closeDialog();
                renderAll();
                toast('✓ Settings & personalization saved!');
            };
        });
    }

    // --- INIT ---
    function init() {
        // Theme restore
        if (localStorage.getItem(KEYS.THEME) === 'light') {
            document.body.classList.add('light-mode');
            const ic = document.getElementById('themeIcon'); if (ic) ic.className = 'fa-solid fa-moon';
        }

        // Sync existing key to native private prefs for CallReplyActivity
        try {
            const existingKey = localStorage.getItem('chronocoach_gemini_key') || '';
            if (existingKey && window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) {
                window.NativeBridge.saveGeminiKeyNative(existingKey);
            }
        } catch (e) {}

        // Wire controls
        document.getElementById('btnTheme').onclick = () => {
            const isLight = document.body.classList.toggle('light-mode');
            localStorage.setItem(KEYS.THEME, isLight ? 'light' : 'dark');
            document.getElementById('themeIcon').className = isLight ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        };
        document.getElementById('btnSettings').onclick = () => openSettingsDialog(false);
        document.getElementById('btnBannerInsertKey').onclick = () => openSettingsDialog(true);
        document.getElementById('btnQuickSheet').onclick = openQuickSheet;
        document.getElementById('healthBarBtn').onclick = () => { window.location.href = './Features/Health_Tracker/index.html'; };
        document.getElementById('btnOpenTodo').onclick = openTodoDialog;
        document.getElementById('btnAddTaskPlus').onclick = () => openAddTaskDialog();
        document.getElementById('btnClosePlanDrawer').onclick = () => document.getElementById('planDrawer').classList.remove('open');
        document.getElementById('hudModalCloseBtn').onclick = closeDialog;
        document.getElementById('hudModalBackdrop').addEventListener('click', (e) => {
            if (e.target.id === 'hudModalBackdrop') closeDialog();
        });

        document.getElementById('btnConnectLive').onclick = () => {
            if (window.ProductoLive && window.ProductoLive.open) window.ProductoLive.open('Manual Live connect');
        };
        document.getElementById('btnMic').onclick = () => {
            if (window.ProductoLive && window.ProductoLive.listenSingleTurn) window.ProductoLive.listenSingleTurn();
        };

        document.getElementById('chatForm').addEventListener('submit', (e) => {
            e.preventDefault();
            const inp = document.getElementById('chatInput');
            const v = inp.value.trim();
            if (v) { inp.value = ''; handleUserInput(v, false); }
        });

        document.querySelectorAll('.hud-chip[data-cmd]').forEach(c => {
            c.addEventListener('click', () => handleUserInput(c.getAttribute('data-cmd'), false));
        });

        // Web calling banner buttons
        document.getElementById('webCallDismissBtn').onclick = stopWebCall;
        document.getElementById('webCallAnswerBtn').onclick = () => { stopWebCall(); if (window.ProductoLive) window.ProductoLive.open('Answered call'); };
        document.getElementById('webCallMicBtn').onclick = () => { stopWebCall(); if (window.ProductoLive) window.ProductoLive.listenSingleTurn(); };

        // Friendly time-of-day greeting
        const p = getProfile();
        const hr = new Date().getHours();
        const greet = hr < 12 ? 'Good morning' : (hr < 17 ? 'Hey, good afternoon' : 'Good evening');
        const namePart = p.name ? `, **${p.name}**` : '';
        appendBotMsg(`👋 **${greet}${namePart}!** I'm **Producto AI**, your friend & daily planner.\n\nI stay **offline-first** to save your quota — say **"open health"**, **"show to-do"**, **"recall me at 5 PM..."**, or **"connect live"** whenever you want to talk!`);

        if (getTasks().length > 0) openPlanDrawer();
        renderAll();

        // Handle deep-link launch params (from Morning Alarm / Call Answer / Widget Talk Live)
        const params = new URLSearchParams(window.location.search || '');
        if (params.get('autoLive') === '1' && window.ProductoLive && window.ProductoLive.open) {
            const reason = params.get('callReason') || 'Checking in';
            setTimeout(() => window.ProductoLive.open(reason), 300);
        }

        window.addEventListener('storage', renderAll);
        window.addEventListener('focus', renderAll);
    }

    // Global Sync Hook used by coach-brain.js
    window.ProductoSync = {
        getContextSnapshot: () => {
            const h = getHealth();
            const s = getWeeklySync();
            return {
                healthBadgeLabel: h.done ? 'Done' : (h.breakToday ? 'Break Day' : 'Pending'),
                weeklyShortLabel: s.goals.length === 0 ? 'None' : `${s.goals.length} active`
            };
        }
    };

    window.ProductoCore = {
        getProfile,
        saveProfile,
        addMemory,
        buildPersonalizationPrompt,
        getTasks,
        addTaskQuick,
        deleteTaskById,
        getWeeklyGoals,
        saveWeeklyGoals,
        getWeeklySync,
        getHealth,
        declareBreakDay,
        addRecallReminder,
        getRecalls,
        getSleep,
        findUnplannedGaps,
        rescueMyDay,
        handleUserInput,
        appendBotMsg,
        appendReceipt,
        openPlanDrawer,
        openTodoDialog,
        openAddTaskDialog,
        openWeeklyGoalsDialog,
        openAlarmsDialog,
        openSleepDialog,
        openSettingsDialog,
        openQuickSheet,
        triggerCallingBanner,
        renderAll,
        toast
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
