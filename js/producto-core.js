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
        ENERGY: 'producto_ai_energy_checkin_v1',
        CHAT_24H: 'producto_ai_chat_24h_v1',
        DIET_LOG: 'productometer_daily_diet_log',
        DIET_GOAL: 'productometer_diet_goal',
        HEALTH_CALORIES: 'productometer_health_calories',
        HEALTH_SESSION_CALORIES: 'productometer_health_session_calories',
        CITY: 'producto_ai_weather_city_v1',
        VOICE_LANG: 'producto_ai_voice_lang',
        RECURRING: 'producto_ai_recurring_v1',
        WATER_PREFIX: 'producto_ai_water_ml_',
        WATER_GOAL: 'producto_ai_water_goal_ml',
        WEIGHT_LOG: 'producto_ai_weight_log_v1',
        NOTES: 'producto_ai_notes_v1',
        WEATHER_CACHE: 'producto_ai_weather_cache_v1'
    };

    const DAY_MS = 24 * 60 * 60 * 1000;
    const DEFAULT_POPUP_MS = 10000;

    function getChat24h() {
        const cutoff = Date.now() - DAY_MS;
        const arr = readJSON(KEYS.CHAT_24H, []);
        const fresh = Array.isArray(arr) ? arr.filter(m => m && m.ts && m.ts >= cutoff && m.text) : [];
        return fresh.slice(-80);
    }

    function recordChat24h(role, text) {
        const clean = String(text || '').replace(/[*#`_]/g, '').trim().slice(0, 420);
        if (!clean) return;
        const list = getChat24h();
        // Avoid duplicate consecutive entries
        const last = list[list.length - 1];
        if (last && last.role === role && last.text === clean) return;
        list.push({ role: role === 'model' ? 'model' : 'user', text: clean, ts: Date.now() });
        writeJSON(KEYS.CHAT_24H, list.slice(-80));
    }

    function clearChat24h() {
        try { localStorage.removeItem(KEYS.CHAT_24H); } catch (e) {}
    }

    function formatChat24hSummary(maxTurns) {
        const list = getChat24h().slice(-(maxTurns || 24));
        if (!list.length) return 'none';
        return list.map(m => {
            const tm = new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            return `[${tm}] ${m.role === 'model' ? 'Producto' : 'User'}: ${m.text}`;
        }).join('\n');
    }

    const HEALTH_MIN_MINS = 15;
    const HEALTH_MIN_STEPS = 3000;

    let currentUndo = null;
    let receiptTimer = null;
    let modalTimerId = null;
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
            p.memories = p.memories.slice(0, 100);
            saveProfile(p);
        }
        return true;
    }

    function buildPersonalizationPrompt(includeChatLog) {
        const p = getProfile();
        const tasks = getTasks();
        const h = getHealth();
        const s = getSleep();
        const sync = getWeeklySync();
        const recalls = getRecalls().filter(r => r.epoch > Date.now());
        const bio = readJSON(KEYS.HEALTH_PROFILE, { weight: 70, height: 175 });
        const energy = readJSON(KEYS.ENERGY, {})[getTodayKey()] || 'not logged';
        const toneMap = {
            friend: 'Warm, friendly, casual buddy tone. Reply concisely in 1-3 short spoken sentences.',
            balanced: 'Balanced, concise coach tone.',
            strict: 'Direct accountability coach tone. Keep replies brief.',
            calm: 'Calm, gentle mentor tone. Keep replies brief.'
        };
        const memText = p.memories.length ? p.memories.map(m => m.text).join('; ') : 'none';
        const cal = getCalorieStats();
        const water = getWaterToday();
        const waterGoal = getWaterGoal();
        const recCount = getRecurring().length;
        const notesCount = getNotes().length;
        const wx = readJSON(KEYS.WEATHER_CACHE, null);
        const wxLine = (wx && wx.temp !== undefined && (Date.now() - (wx.ts || 0)) < 6 * 3600000)
            ? `${Math.round(wx.temp)}°C ${wx.desc} (${wx.label || 'local'}) — Tip: ${wx.tip || ''}` : 'not fetched yet';
        const base = `You are Producto AI (strictly named "Producto AI" / "Producto", NEVER Jarvis).
TONE: ${toneMap[p.tone] || toneMap.friend}
LANGUAGE: Understand English, Hindi (Devanagari), and Hinglish seamlessly. Reply in the same language the user used (English, Hindi, or natural Hinglish).
REMINDER RULE: When the user asks to add/schedule a task or session and did NOT specify whether they want a reminder alarm, ASK FIRST ("Should I set a reminder alarm for it?" / "Kya iske liye reminder alarm laga doon?") BEFORE calling add_task! Only call add_task once remind is known (true or false).
COLLISION RULE: If add_task or edit_task returns collision:true, clearly tell the user which existing task overlaps AND suggest the returned nextFreeSlot (if present). Call again with force:true only if user confirms overlap.
USER: ${p.name || 'Friend'} | TIME: ${new Date().toLocaleString()} | ENERGY: ${energy}
ROUTINE: Wake ${p.wakeup}, Bed ${p.bedtime}, Peak ${p.peakHours}, Gap alert ${p.gapThresholdMins}m
WEATHER: ${wxLine}
SLEEP: ${s.confirmed || s.napMins > 0 ? fmtDur(s.totalMins) : 'not logged'} / ${fmtDur(s.targetMins)}
HEALTH: ${h.gateStatus} (${h.steps} steps, ${h.workoutMins}m workout, ${cal.burned} kcal burned, ${bio.weight}kg/${bio.height}cm, BMI ${cal.bmi})
DIET: ${cal.consumed} / ${cal.target} kcal (${cal.protein}g P, ${cal.carbs}g C, ${cal.fat}g F) | WATER: ${water} / ${waterGoal} ml | Goal: ${cal.goal}
TASKS: ${tasks.map(t => `${fmtMins12h(t.startMin || 0)}-${fmtMins12h((t.startMin || 0) + (t.durationMinutes || t.durationMin || 60))} ${t.title} [${t.completed ? 'DONE' : 'TODO'}]${t.reminder !== false ? ' 🔔' : ''}`).join('; ') || 'none'}
RECURRING: ${recCount} rules | NOTES: ${notesCount} saved
WEEKLY GOALS: ${sync.goals.map(g => `${g.title} ${g.pct}%`).join('; ') || 'none'}
RECALLS: ${recalls.map(r => `${r.text} (${r.label})`).join('; ') || 'none'}
RULES: ${p.customRules.join('; ') || 'none'}
MEMORY (${p.memories.length} facts): ${memText}`;
        if (includeChatLog === false) return base;
        return `${base}\nRECENT 24H CONVERSATION:\n${formatChat24hSummary(24)}`;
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

    function getDietLog() {
        const log = readJSON(KEYS.DIET_LOG, []);
        return Array.isArray(log) ? log : [];
    }

    function getCalorieStats() {
        const bio = readJSON(KEYS.HEALTH_PROFILE, { weight: 70, height: 175, age: 21, gender: 'male' });
        const w = Number(bio.weight) || 70;
        const h = Number(bio.height) || 175;
        const a = Number(bio.age) || 21;
        const female = String(bio.gender || 'male').toLowerCase() === 'female';
        const bmr = Math.round((10 * w) + (6.25 * h) - (5 * a) + (female ? -161 : 5));
        const tdee = Math.round(bmr * 1.35);
        const goal = localStorage.getItem(KEYS.DIET_GOAL) || 'maintain';
        let target = tdee;
        if (goal === 'cut' || goal === 'lose') target = Math.max(1200, tdee - 500);
        else if (goal === 'bulk' || goal === 'gain') target = tdee + 350;

        const log = getDietLog();
        let consumed = 0, protein = 0, carbs = 0, fat = 0;
        log.forEach(item => {
            consumed += Number(item.calories) || 0;
            protein += Number(item.protein) || 0;
            carbs += Number(item.carbs) || 0;
            fat += Number(item.fat) || 0;
        });
        const burned = Math.max(
            parseInt(localStorage.getItem(KEYS.HEALTH_CALORIES) || '0', 10) || 0,
            parseInt(localStorage.getItem(KEYS.HEALTH_SESSION_CALORIES) || '0', 10) || 0
        );
        const hm = h / 100;
        const bmi = hm > 0 ? Math.round((w / (hm * hm)) * 10) / 10 : 0;
        return {
            bmr, tdee, goal, target,
            consumed: Math.round(consumed),
            remaining: Math.max(0, Math.round(target - consumed)),
            burned,
            protein: Math.round(protein * 10) / 10,
            carbs: Math.round(carbs),
            fat: Math.round(fat * 10) / 10,
            bmi,
            count: log.length
        };
    }

    function addDietEntry({ food_name, calories, protein, carbs, fat, qty, unit, is_veg }) {
        const name = String(food_name || '').trim();
        if (!name) return null;
        const entry = {
            id: 'diet_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
            name,
            qty: Number(qty) > 0 ? Number(qty) : 1,
            unit: unit || 'serving',
            calories: Math.max(0, Math.round(Number(calories) || 0)),
            protein: Math.max(0, Math.round((Number(protein) || 0) * 10) / 10),
            carbs: Math.max(0, Math.round(Number(carbs) || 0)),
            fat: Math.max(0, Math.round((Number(fat) || 0) * 10) / 10),
            isVeg: is_veg !== false,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            source: 'producto_ai'
        };
        const log = getDietLog();
        log.push(entry);
        writeJSON(KEYS.DIET_LOG, log);
        renderAll();
        return entry;
    }

    // --- INDIAN FOOD OFFLINE MACRO LIBRARY (~32 common staples) ---
    const INDIAN_FOODS = [
        { k: ['aloo paratha', 'alu paratha'], name: 'Aloo Paratha', cal: 290, p: 6, c: 38, f: 13, u: 'piece', veg: true },
        { k: ['paneer paratha'], name: 'Paneer Paratha', cal: 310, p: 12, c: 32, f: 14, u: 'piece', veg: true },
        { k: ['paratha', 'parantha'], name: 'Paratha', cal: 210, p: 5, c: 28, f: 9, u: 'piece', veg: true },
        { k: ['roti', 'chapati', 'chapatti', 'phulka'], name: 'Roti', cal: 105, p: 3.5, c: 18, f: 2, u: 'piece', veg: true },
        { k: ['naan'], name: 'Naan', cal: 260, p: 8, c: 44, f: 6, u: 'piece', veg: true },
        { k: ['dal tadka', 'dal fry', 'dal', 'daal'], name: 'Dal', cal: 180, p: 9, c: 24, f: 5, u: 'bowl', veg: true },
        { k: ['rajma'], name: 'Rajma', cal: 220, p: 11, c: 32, f: 5, u: 'bowl', veg: true },
        { k: ['chole', 'chana masala', 'chana'], name: 'Chole', cal: 240, p: 11, c: 34, f: 7, u: 'bowl', veg: true },
        { k: ['paneer bhurji', 'paneer'], name: 'Paneer', cal: 265, p: 18, c: 6, f: 19, u: '100g', veg: true },
        { k: ['rice', 'chawal'], name: 'Cooked Rice', cal: 205, p: 4, c: 45, f: 0.5, u: 'bowl', veg: true },
        { k: ['khichdi'], name: 'Khichdi', cal: 215, p: 8, c: 35, f: 4.5, u: 'bowl', veg: true },
        { k: ['poha'], name: 'Poha', cal: 250, p: 5, c: 40, f: 8, u: 'plate', veg: true },
        { k: ['upma'], name: 'Upma', cal: 240, p: 6, c: 36, f: 8, u: 'bowl', veg: true },
        { k: ['masala dosa'], name: 'Masala Dosa', cal: 340, p: 7, c: 50, f: 12, u: 'piece', veg: true },
        { k: ['dosa'], name: 'Plain Dosa', cal: 165, p: 4, c: 29, f: 4, u: 'piece', veg: true },
        { k: ['idli'], name: 'Idli', cal: 60, p: 2, c: 12, f: 0.4, u: 'piece', veg: true },
        { k: ['curd', 'dahi', 'yogurt'], name: 'Curd (Dahi)', cal: 95, p: 5, c: 7, f: 5, u: 'bowl', veg: true },
        { k: ['milk', 'doodh', 'dudh'], name: 'Milk', cal: 150, p: 8, c: 12, f: 8, u: 'glass', veg: true },
        { k: ['boiled egg', 'egg', 'anda', 'ande'], name: 'Boiled Egg', cal: 78, p: 6.3, c: 0.6, f: 5.3, u: 'piece', veg: false },
        { k: ['omelette', 'omlette'], name: 'Omelette (2 eggs)', cal: 210, p: 13, c: 2, f: 16, u: 'serving', veg: false },
        { k: ['chicken breast', 'chicken'], name: 'Chicken', cal: 230, p: 31, c: 0, f: 10, u: '100g', veg: false },
        { k: ['banana', 'kela'], name: 'Banana', cal: 105, p: 1.3, c: 27, f: 0.3, u: 'piece', veg: true },
        { k: ['apple', 'seb'], name: 'Apple', cal: 95, p: 0.5, c: 25, f: 0.3, u: 'piece', veg: true },
        { k: ['oats'], name: 'Oats Bowl', cal: 190, p: 7, c: 32, f: 4, u: 'bowl', veg: true },
        { k: ['chai', 'tea'], name: 'Chai (Milk Tea)', cal: 75, p: 2, c: 10, f: 3, u: 'cup', veg: true },
        { k: ['black coffee'], name: 'Black Coffee', cal: 5, p: 0, c: 1, f: 0, u: 'cup', veg: true },
        { k: ['coffee'], name: 'Milk Coffee', cal: 90, p: 3, c: 11, f: 3.5, u: 'cup', veg: true },
        { k: ['samosa'], name: 'Samosa', cal: 260, p: 4, c: 32, f: 13, u: 'piece', veg: true },
        { k: ['maggi', 'maggie'], name: 'Maggi', cal: 310, p: 7, c: 44, f: 12, u: 'pack', veg: true },
        { k: ['peanut butter'], name: 'Peanut Butter', cal: 95, p: 4, c: 3.5, f: 8, u: 'tbsp', veg: true },
        { k: ['whey', 'protein shake'], name: 'Whey Protein Shake', cal: 125, p: 24, c: 3, f: 1.5, u: 'scoop', veg: true },
        { k: ['sprouts', 'moong sprouts'], name: 'Sprouts', cal: 110, p: 8, c: 18, f: 0.5, u: 'bowl', veg: true },
        { k: ['almonds', 'badam'], name: 'Almonds', cal: 70, p: 2.5, c: 2.5, f: 6, u: '10 pcs', veg: true }
    ];

    function parseQtyFromText(s) {
        const num = s.match(/(\d+(?:\.\d+)?)/);
        if (num) return Math.max(0.25, Math.min(20, parseFloat(num[1])));
        if (/\b(?:aadha|aadhi|half)\b/i.test(s)) return 0.5;
        if (/\b(?:char|chaar|four)\b/i.test(s)) return 4;
        if (/\b(?:teen|three)\b/i.test(s)) return 3;
        if (/\b(?:do|two)\b/i.test(s)) return 2;
        if (/\b(?:ek|one)\b/i.test(s)) return 1;
        return 1;
    }

    function lookupFoodOffline(rawText) {
        const low = String(rawText || '').toLowerCase();
        if (!low.trim()) return null;
        for (const item of INDIAN_FOODS) {
            for (const kw of item.k) {
                if (low.includes(kw)) {
                    const qty = parseQtyFromText(low);
                    return {
                        food_name: `${qty !== 1 ? qty + 'x ' : ''}${item.name}`,
                        baseName: item.name,
                        qty,
                        unit: item.u,
                        calories: Math.round(item.cal * qty),
                        protein: Math.round(item.p * qty * 10) / 10,
                        carbs: Math.round(item.c * qty),
                        fat: Math.round(item.f * qty * 10) / 10,
                        is_veg: item.veg
                    };
                }
            }
        }
        return null;
    }

    // --- WATER TRACKER ---
    function getWaterGoal() { return Math.max(500, parseInt(localStorage.getItem(KEYS.WATER_GOAL) || '2500', 10) || 2500); }
    function setWaterGoal(ml) { try { localStorage.setItem(KEYS.WATER_GOAL, String(Math.max(500, Math.min(8000, Math.round(ml))))); } catch (e) {} }
    function getWaterToday() { return Math.max(0, parseInt(localStorage.getItem(KEYS.WATER_PREFIX + getTodayKey()) || '0', 10) || 0); }
    function addWater(ml) {
        const next = Math.max(0, getWaterToday() + Math.round(Number(ml) || 250));
        try { localStorage.setItem(KEYS.WATER_PREFIX + getTodayKey(), String(next)); window.dispatchEvent(new Event('storage')); } catch (e) {}
        renderAll();
        return next;
    }

    // --- WEIGHT LOG & TREND ---
    function getWeightLog() {
        const list = readJSON(KEYS.WEIGHT_LOG, []);
        return Array.isArray(list) ? list : [];
    }
    function logWeight(kg) {
        const val = Math.round(Number(kg) * 10) / 10;
        if (!val || val < 20 || val > 350) return null;
        const today = getTodayKey();
        const log = getWeightLog().filter(x => x && x.dateKey !== today);
        log.push({ dateKey: today, weight: val, at: Date.now() });
        log.sort((a, b) => (a.dateKey || '').localeCompare(b.dateKey || ''));
        writeJSON(KEYS.WEIGHT_LOG, log.slice(-90));
        const bio = readJSON(KEYS.HEALTH_PROFILE, { weight: 70, height: 175, age: 21, gender: 'male' });
        bio.weight = val;
        writeJSON(KEYS.HEALTH_PROFILE, bio);
        renderAll();
        return { weight: val, count: log.length };
    }

    // --- QUICK NOTES / BRAIN DUMP ---
    function getNotes() {
        const list = readJSON(KEYS.NOTES, []);
        return Array.isArray(list) ? list : [];
    }
    function addNote(text) {
        const clean = String(text || '').trim();
        if (!clean) return null;
        const note = { id: 'note_' + Date.now() + '_' + Math.floor(Math.random() * 999), text: clean, at: new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) };
        const list = getNotes();
        list.unshift(note);
        writeJSON(KEYS.NOTES, list.slice(0, 120));
        renderAll();
        return note;
    }
    function deleteNote(id) {
        const list = getNotes();
        const next = list.filter(n => n.id !== id);
        if (next.length === list.length) return false;
        writeJSON(KEYS.NOTES, next);
        renderAll();
        return true;
    }

    // --- RECURRING TASKS ---
    function getRecurring() {
        const list = readJSON(KEYS.RECURRING, []);
        return Array.isArray(list) ? list : [];
    }
    function saveRecurring(list) { writeJSON(KEYS.RECURRING, list); }

    function matchesRecurringToday(rule, dateObj) {
        const dow = (dateObj || new Date()).getDay(); // 0=Sun..6=Sat
        if (rule.pattern === 'weekdays') return dow >= 1 && dow <= 5;
        if (rule.pattern === 'weekends') return dow === 0 || dow === 6;
        if (rule.pattern === 'custom' && Array.isArray(rule.days)) return rule.days.includes(dow);
        return true; // 'daily'
    }

    function applyRecurringTasksForToday() {
        const rules = getRecurring();
        if (!rules.length) return 0;
        const today = new Date();
        const list = getTasks();
        let added = 0;
        rules.forEach(rule => {
            if (!matchesRecurringToday(rule, today)) return;
            if (list.some(t => t.recurringId === rule.id)) return;
            const colorMap = { academics: '#38bdf8', health: '#00e5ff', skills: '#8b5cf6', other: '#a855f7' };
            const dur = Math.max(5, Math.min(480, Number(rule.durationMins) || 60));
            const s = Math.max(0, Math.min(1439, Number(rule.startMin) || 540));
            const task = {
                id: 'rec_' + rule.id + '_' + getTodayKey(),
                recurringId: rule.id,
                title: rule.title,
                category: rule.category || 'other',
                color: colorMap[rule.category] || '#38bdf8',
                startMin: s,
                durationMin: dur,
                durationMinutes: dur,
                timeDisplayStr: `${fmtMins12h(s)} - ${fmtMins12h(s + dur)}`,
                reminder: rule.reminder !== false,
                completed: false
            };
            list.push(task);
            added++;
            if (task.reminder && window.NativeBridge && window.NativeBridge.scheduleAlarm) {
                const d = new Date(); d.setHours(Math.floor(s / 60), s % 60, 0, 0);
                if (d.getTime() > Date.now()) window.NativeBridge.scheduleAlarm(task.id, task.title, fmtMins12h(s), d.getTime());
            }
        });
        if (added > 0) saveTasks(list);
        return added;
    }

    function addRecurringTask({ title, category, startMin, durationMins, reminder, pattern, days }) {
        const rule = {
            id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 999),
            title: String(title || 'Routine').trim(),
            category: category || 'other',
            startMin: Math.max(0, Math.min(1439, Number(startMin) || 420)),
            durationMins: Math.max(5, Math.min(480, Number(durationMins) || 60)),
            reminder: reminder !== false,
            pattern: ['daily', 'weekdays', 'weekends', 'custom'].includes(pattern) ? pattern : 'daily',
            days: Array.isArray(days) ? days : []
        };
        const rules = getRecurring();
        rules.push(rule);
        saveRecurring(rules);
        applyRecurringTasksForToday();
        renderAll();
        return rule;
    }

    function deleteRecurringTask(idOrTitle) {
        const rules = getRecurring();
        const key = String(idOrTitle || '').toLowerCase();
        const target = rules.find(r => r.id === idOrTitle || (r.title || '').toLowerCase().includes(key));
        if (!target) return false;
        saveRecurring(rules.filter(r => r.id !== target.id));
        renderAll();
        return target;
    }

    // --- SMART NEXT-FREE-SLOT SUGGESTION ---
    function findNextFreeSlot(preferredStartMin, durationMins, excludeId) {
        const dur = Math.max(5, Math.min(480, Number(durationMins) || 60));
        let start = Math.ceil(Math.max(0, Number(preferredStartMin) || 0) / 15) * 15;
        const limit = 23 * 60 + 30;
        for (let cand = start; cand + dur <= limit; cand += 15) {
            if (findCollisions(cand, dur, excludeId).length === 0) {
                return {
                    startMin: cand,
                    endMin: cand + dur,
                    hour: Math.floor(cand / 60),
                    minute: cand % 60,
                    timeDisplayStr: `${fmtMins12h(cand)} - ${fmtMins12h(cand + dur)}`
                };
            }
        }
        return null;
    }

    // --- CALL REPLY SYNC (Interconnects CallReplyActivity with Main Dashboard + 24h AI Memory!) ---
    function applyCallActionObj(ev) {
        if (!ev || !ev.action) return;
        const reason = String(ev.reason || '').trim();
        const lowReason = reason.toLowerCase();
        if (ev.action === 'done' && lowReason) {
            const tasks = getTasks();
            const match = tasks.find(t => !t.completed && lowReason.includes((t.title || '').toLowerCase().slice(0, 12)));
            if (match && match.category !== 'health') {
                match.completed = true; saveTasks(tasks);
            }
            recordChat24h('user', `On call (${reason}): Marked done.`);
            showReceipt(`Call done: ${reason}`);
        } else if (ev.action === 'skip') {
            recordChat24h('user', `On call (${reason}): Skipped.`);
            showReceipt(`Skipped: ${reason}`);
        } else if (ev.action === 'snooze' && ev.minutes) {
            recordChat24h('user', `On call (${reason}): Snoozed ${ev.minutes} min.`);
            showReceipt(`Call snoozed ${ev.minutes}m`);
        } else if (ev.action === 'snooze_at') {
            recordChat24h('user', `On call (${reason}): ${ev.note || 'Rescheduled'}.`);
            showReceipt(ev.note || 'Call rescheduled');
        } else if (ev.action === 'ack') {
            recordChat24h('user', `On call (${reason}): I'm active / got it.`);
        }
    }

    function drainCallActions() {
        try {
            if (window.NativeBridge && window.NativeBridge.drainPendingCallActions) {
                const list = window.NativeBridge.drainPendingCallActions();
                if (Array.isArray(list) && list.length) {
                    list.forEach(applyCallActionObj);
                    renderAll();
                }
            }
        } catch (e) {}
    }

    // --- JSON BACKUP & RESTORE ---
    function exportBackupJson(includeKey) {
        const data = {};
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (!k) continue;
            if (!includeKey && k === 'chronocoach_gemini_key') continue;
            if (k.startsWith('producto_ai_') || k.startsWith('productometer_') || k === 'chronocoach_gemini_key') {
                data[k] = localStorage.getItem(k);
            }
        }
        const payload = JSON.stringify({ app: 'Producto AI', version: '1.0.4', exportedAt: new Date().toISOString(), keys: data }, null, 2);
        const blob = new Blob([payload], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `producto_ai_backup_${getTodayKey()}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return { ok: true, count: Object.keys(data).length };
    }

    function importBackupJson(rawText) {
        const parsed = JSON.parse(rawText || '{}');
        const map = parsed && parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : null;
        if (!map) throw new Error('Invalid backup format');
        let restored = 0;
        Object.keys(map).forEach(k => {
            if (k.startsWith('producto_ai_') || k.startsWith('productometer_') || k === 'chronocoach_gemini_key') {
                if (typeof map[k] === 'string') { localStorage.setItem(k, map[k]); restored++; }
            }
        });
        renderAll();
        return { ok: true, restored };
    }

    function findCollisions(startMin, durationMins, excludeId) {
        const aStart = Math.max(0, Math.min(1439, Number(startMin) || 0));
        const aDur = Math.max(5, Math.min(480, Number(durationMins) || 60));
        const aEnd = aStart + aDur;
        return getTasks().filter(t => {
            if (t.completed) return false;
            if (excludeId && t.id === excludeId) return false;
            const bStart = Number(t.startMin) || 0;
            const bEnd = bStart + (Number(t.durationMinutes || t.durationMin) || 60);
            return aStart < bEnd && bStart < aEnd;
        });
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

    function editTask(matchIdOrTitle, updates) {
        updates = updates || {};
        const list = getTasks();
        let t = list.find(x => x.id === matchIdOrTitle);
        if (!t) {
            const key = String(matchIdOrTitle || '').toLowerCase().trim();
            if (key) t = list.find(x => (x.title || '').toLowerCase().includes(key));
        }
        if (!t) return { ok: false, error: 'Task not found' };

        const newStart = (typeof updates.startMin === 'number' && !isNaN(updates.startMin))
            ? Math.max(0, Math.min(1439, updates.startMin)) : (Number(t.startMin) || 0);
        const newDur = (typeof updates.durationMins === 'number' && !isNaN(updates.durationMins))
            ? Math.max(5, Math.min(480, updates.durationMins)) : (Number(t.durationMinutes || t.durationMin) || 60);

        if (!updates.force) {
            const conflicts = findCollisions(newStart, newDur, t.id);
            if (conflicts.length > 0) {
                const nextSlot = findNextFreeSlot(newStart, newDur, t.id);
                return {
                    ok: false,
                    collision: true,
                    conflictingTask: conflicts[0].title,
                    time: conflicts[0].timeDisplayStr || fmtMins12h(conflicts[0].startMin || 0),
                    nextFreeSlot: nextSlot ? nextSlot.timeDisplayStr : null,
                    nextFreeHour: nextSlot ? nextSlot.hour : null,
                    nextFreeMinute: nextSlot ? nextSlot.minute : null,
                    nextFreeStartMin: nextSlot ? nextSlot.startMin : null,
                    conflicts: conflicts.map(c => ({ id: c.id, title: c.title, time: c.timeDisplayStr || fmtMins12h(c.startMin || 0) }))
                };
            }
        }

        const colorMap = { academics: '#38bdf8', health: '#00e5ff', skills: '#8b5cf6', other: '#a855f7' };
        if (updates.title) t.title = String(updates.title).trim();
        if (updates.category && colorMap[updates.category]) { t.category = updates.category; t.color = colorMap[updates.category]; }
        if (typeof updates.reminder === 'boolean') t.reminder = updates.reminder;
        t.startMin = newStart;
        t.durationMin = newDur;
        t.durationMinutes = newDur;
        t.timeDisplayStr = `${fmtMins12h(newStart)} - ${fmtMins12h(newStart + newDur)}`;
        saveTasks(list);

        if (window.NativeBridge && window.NativeBridge.cancelAlarm) window.NativeBridge.cancelAlarm(t.id);
        if (t.reminder !== false && window.NativeBridge && window.NativeBridge.scheduleAlarm) {
            const d = new Date(); d.setHours(Math.floor(newStart / 60), newStart % 60, 0, 0);
            if (d.getTime() > Date.now()) window.NativeBridge.scheduleAlarm(t.id, t.title, fmtMins12h(newStart), d.getTime());
        }
        renderAll();
        return { ok: true, task: t };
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

        // 1. Stop / Start Live mode via voice (English + Hindi/Hinglish)!
        if (/\b(?:stop\s+live|end\s+live|disconnect\s+live|exit\s+live|live\s+band\s+karo|live\s+roko)\b|लाइव\s*बंद|लाइव\s*रोको/i.test(low)) {
            if (window.ProductoLive) window.ProductoLive.stopLive();
            showReceipt('Live stopped');
            return;
        }
        if (/\b(?:live|connect\s+live|go\s+live|start\s+live|talk\s+live|live\s+chalu|live\s+shuru)\b|लाइव\s*शुरू|लाइव\s*चालू/i.test(low)) {
            closeMenu();
            if (window.ProductoLive) window.ProductoLive.startLive('Live requested by user');
            return;
        }

        // 2. Offline in-app navigation & 10s popups (English + Hindi + Hinglish, ZERO canned chat!)
        if (/\b(?:weather|mausam|tapman|temperature)\b|मौसम|तापमान/i.test(low)) {
            closeMenu();
            const cm = text.match(/(?:weather|mausam|tapman|temperature)\s+(?:in|of|at|ka|ki|mein|me)\s+([a-zA-Z ]{2,28})/i);
            showWeatherPopup(cm ? cm[1].trim() : '');
            return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?(?:workout|gym)\b|\b(?:workout|gym)\s+(?:kholo|open)\b|वर्कआउट\s*खोलो/i.test(low)) {
            showReceipt('Opening Workout');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=workout'; }, 180);
            return;
        }
        if (/\b(?:open|go\s+to|kholo|dikhao)\s+(?:the\s+)?(?:all\s+)?exercises?\b|\bexercises?\s+(?:kholo|dikhao|open)\b|एक्सरसाइज\s*खोलो/i.test(low)) {
            showReceipt('Opening Exercises');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=exercises'; }, 180);
            return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?(?:running|run)\b|\b(?:running|run)\s+(?:kholo|open)\b|रनिंग\s*खोलो/i.test(low)) {
            showReceipt('Opening Running');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=running'; }, 180);
            return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?(?:hiit|cardio|warmup|warm[\s-]?up)\b|\b(?:hiit|cardio|warmup|warm[\s-]?up)\s+(?:kholo|open)\b|कार्डियो\s*खोलो/i.test(low)) {
            showReceipt('Opening HIIT & Cardio');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=hiit'; }, 180);
            return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?physical\s+activit|\bphysical\s+activit\w*\s+(?:kholo|open)\b/i.test(low)) {
            showReceipt('Opening Physical Activities');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=physical'; }, 180);
            return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?(?:bmi|body\s+stats)\b|\bbmi\s+(?:kholo|dikhao|check|status)\b/i.test(low)) {
            showReceipt('Opening Body Stats');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=bmi'; }, 180);
            return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?diet\s+(?:calculator|section|tracker)\b|\bdiet\s+(?:calculator|section|tracker)\s+(?:kholo|open)\b/i.test(low)) {
            showReceipt('Opening Diet Tracker');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html?section=diet'; }, 180);
            return;
        }
        if (/\b(?:show|open|view|check|dikhao|batao)\s+(?:my\s+|aaj\s+ki\s+|today'?s?\s+)?(?:calories?|kcal)\b|\b(?:calories?|kcal)\s+(?:dikhao|batao|show|check|status|kitni)\b|कैलोरी/i.test(low) || /^(?:calories?|kcal)$/i.test(low)) {
            closeMenu(); showCaloriesPopup(); return;
        }
        if (/\b(?:show|open|view|dikhao|batao)\s+(?:my\s+|aaj\s+ka\s+|today'?s?\s+)?(?:diet|meals?|khana|food\s+log)\b|\b(?:diet|meals?|khana|food\s+log)\s+(?:dikhao|batao|show|open|kholo)\b|डाइट|खाना\s*दिखाओ/i.test(low) || /^(?:diet|khana)$/i.test(low)) {
            closeMenu(); showDietPopup(); return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?health\b|\bhealth\s+(?:kholo|open)\b|हेल्थ\s*खोलो/i.test(low)) {
            showReceipt('Opening Health');
            setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html'; }, 180);
            return;
        }
        if (/\b(?:show|view|check|dikhao|status|batao)\s+(?:my\s+)?(?:health|steps|kadam)\b|\b(?:health|steps|kadam)\s+(?:dikhao|batao|show|status|check|kitne)\b|हेल्थ\s*दिखाओ|कदम\s*दिखाओ/i.test(low) || /^(?:health|steps)$/i.test(low)) {
            closeMenu(); showHealthPopup(); return;
        }
        if (/\b(?:open|show|kholo)\s+(?:the\s+)?(?:add\s+task|new\s+task)\b|\btask\s+(?:jodo|add\s+karo|kholo)\b|टास्क\s*जोड़ो/i.test(low)) {
            closeMenu(); openAddTaskDialog(); return;
        }
        if (/\b(?:show|open|view|dikhao)\s+(?:my\s+|meri\s+)?(?:to[\s-]?do|tasks?|task\s+list)\b|\b(?:to[\s-]?do|tasks?|task\s+list)\s+(?:dikhao|batao|show|open|kholo)\b|टू\s*डू\s*दिखाओ|लिस्ट\s*दिखाओ/i.test(low) || /^(?:to[\s-]?do|tasks?)$/i.test(low)) {
            closeMenu(); openTodoDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return;
        }
        if (/\b(?:open|go\s+to|kholo)\s+(?:the\s+)?planner\b|\bplanner\s+(?:kholo|open)\b/i.test(low)) { window.location.href = './Features/Day Planner/planner-index.html'; return; }
        if (/\b(?:open|show|dikhao|kholo)\s+(?:my\s+)?(?:alarms?|reminders?)\b|\b(?:alarms?|reminders?)\s+(?:dikhao|kholo|show|open)\b|अलार्म\s*दिखाओ|अलार्म\s*खोलो/i.test(low)) { closeMenu(); openAlarmsDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return; }
        if (/\b(?:open|show|dikhao|kholo)\s+(?:my\s+)?(?:sleep|neend)\b|\b(?:sleep|neend)\s+(?:dikhao|kholo|show|open)\b|नींद\s*दिखाओ/i.test(low)) { closeMenu(); openSleepDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return; }
        if (/\b(?:open|show|kholo)\s+(?:my\s+)?settings\b|\bsettings?\s+(?:kholo|open)\b|सेटिंग/i.test(low)) { closeMenu(); openSettingsDialog(); return; }
        if (/\b(?:show|open|dikhao)\s+(?:my\s+)?weekly\s+(?:goals?|tasks?|targets?)\b|\bweekly\s+(?:goals?|tasks?|targets?)\s+(?:dikhao|kholo|show)\b/i.test(low)) { closeMenu(); openWeeklyGoalsDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return; }
        if (/\b(?:open|show|kholo)\s+(?:the\s+)?menu\b|\bmenu\s+(?:kholo|open)\b|मेन्यू\s*खोलो/i.test(low)) { openMenu(); return; }
        // Water tracker (offline English + Hindi/Hinglish)
        if (/\b(?:paani|pani|water|hydration|glass\s+of\s+water)\b|पानी/i.test(low)) {
            closeMenu();
            const mlM = low.match(/(\d+(?:\.\d+)?)\s*(ml|l|litre|liter|glass|glasses)?/);
            if (/\b(?:show|dikhao|status|check|kitna)\b/i.test(low) && !/\b(?:piya|drank|log|add)\b/i.test(low)) {
                showWaterPopup({ autoCloseMs: DEFAULT_POPUP_MS }); return;
            }
            let ml = 250;
            if (mlM) {
                const v = parseFloat(mlM[1]);
                const u = mlM[2] || '';
                if (u.startsWith('l')) ml = Math.round(v * 1000);
                else if (u.startsWith('g')) ml = Math.round(v * 250);
                else if (v >= 50) ml = Math.round(v);
                else ml = Math.round(v * 250);
            }
            if (/\b(?:piya|drank|log|add|pila|had|drink|plus)\b/i.test(low) || mlM) {
                addWater(ml);
            }
            showWaterPopup({ autoCloseMs: DEFAULT_POPUP_MS, addedMl: ml });
            return;
        }
        // Weight log & trend (offline English + Hindi/Hinglish)
        if (/\b(?:weight|vajan|wazan)\b|वजन/i.test(low)) {
            closeMenu();
            const wm = low.match(/(\d{2,3}(?:\.\d+)?)\s*(?:kg|kilo|kilos)?/);
            if (wm && !/\b(?:dikhao|show|trend|chart|graph)\b/i.test(low)) {
                logWeight(parseFloat(wm[1]));
            }
            showWeightPopup({ autoCloseMs: DEFAULT_POPUP_MS });
            return;
        }
        // Quick Notes / Brain Dump (offline English + Hindi/Hinglish)
        const noteM = text.match(/^(?:note\s+karlo|note\s+karo|quick\s+note|note\s*:|take\s+a?\s*note|likh\s+lo)\s+(.+)/i);
        if (noteM) {
            closeMenu();
            const n = addNote(noteM[1].trim());
            openNotesDialog('', { autoCloseMs: DEFAULT_POPUP_MS, highlight: n ? n.id : null });
            return;
        }
        if (/\b(?:show|open|dikhao|kholo)\s+(?:my\s+)?notes?\b|\bnotes?\s+(?:dikhao|kholo|show|open)\b|नोट्स\s*दिखाओ/i.test(low) || /^notes?$/i.test(low)) {
            closeMenu(); openNotesDialog('', { autoCloseMs: DEFAULT_POPUP_MS }); return;
        }
        // Recurring Tasks (offline English + Hindi/Hinglish)
        if (/\b(?:recurring|daily\s+tasks?|routine\s+tasks?|roz\s+ke\s+tasks?|repeat\s+tasks?)\b|रोज\s*के\s*टास्क/i.test(low)) {
            closeMenu(); openRecurringDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return;
        }
        // Offline Indian food quick meal logging ("khaya 2 paratha", "ate 2 boiled eggs", "log 1 bowl dal")
        if (/\b(?:ate|log\s+food|log\s+meal|khaya|khayi|khaye|had)\b/i.test(low)) {
            const match = lookupFoodOffline(low);
            if (match) {
                closeMenu();
                const entry = addDietEntry(match);
                if (entry) showDietPopup({ autoCloseMs: DEFAULT_POPUP_MS, highlight: entry.name });
                return;
            }
        }
        if (/\b(?:test\s+call|simulate\s+call)\b/i.test(low)) { closeMenu(); triggerCallingBanner('Producto AI Calling', 'Test call · Tap Mic or Answer Live'); return; }
        if (/\b(?:declare\s+)?break\s+day\b|\baaj\s+break\b/i.test(low)) { declareBreakDay('Break day'); return; }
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
        { name: 'add_task', description: 'Schedule a task or session in today\'s planner. IMPORTANT: If user did NOT specify whether they want a reminder/alarm, ASK FIRST before calling this tool! Checks for time collisions automatically.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, category: { type: 'STRING', description: 'academics, health, skills, or other' }, start_hour: { type: 'NUMBER', description: '0-23' }, start_minute: { type: 'NUMBER', description: '0-59' }, duration_minutes: { type: 'NUMBER' }, remind: { type: 'BOOLEAN', description: 'true to set an alarm/reminder, false for silent schedule' }, force: { type: 'BOOLEAN', description: 'Only true if user explicitly confirms scheduling over an overlapping task' } }, required: ['title', 'start_hour'] } },
        { name: 'edit_task', description: 'Reschedule or edit an existing task by title keyword. Checks for time collisions automatically.', parameters: { type: 'OBJECT', properties: { target_title: { type: 'STRING', description: 'Existing task title or keyword' }, new_title: { type: 'STRING' }, new_hour: { type: 'NUMBER', description: '0-23' }, new_minute: { type: 'NUMBER', description: '0-59' }, new_duration_minutes: { type: 'NUMBER' }, category: { type: 'STRING' }, remind: { type: 'BOOLEAN' }, force: { type: 'BOOLEAN' } }, required: ['target_title'] } },
        { name: 'check_conflicts', description: 'Check whether a proposed time slot collides with any existing task.', parameters: { type: 'OBJECT', properties: { start_hour: { type: 'NUMBER' }, start_minute: { type: 'NUMBER' }, duration_minutes: { type: 'NUMBER' } }, required: ['start_hour'] } },
        { name: 'delete_task', description: 'Remove a scheduled task by title keyword.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' } }, required: ['title'] } },
        { name: 'open_add_task', description: 'Open the Add Task dialog box on screen.', parameters: { type: 'OBJECT', properties: { prefill_hour: { type: 'NUMBER' }, prefill_minute: { type: 'NUMBER' } } } },
        { name: 'add_diet', description: 'Log a food or meal entry into today\'s diet tracker with estimated calories and macros.', parameters: { type: 'OBJECT', properties: { food_name: { type: 'STRING' }, calories: { type: 'NUMBER' }, protein: { type: 'NUMBER' }, carbs: { type: 'NUMBER' }, fat: { type: 'NUMBER' }, qty: { type: 'NUMBER' }, unit: { type: 'STRING' }, is_veg: { type: 'BOOLEAN' } }, required: ['food_name', 'calories'] } },
        { name: 'show_diet_popup', description: 'Show today\'s Diet & meals popup (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'show_calories_popup', description: 'Show today\'s Calories consumed vs target & macros popup (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'show_health_popup', description: 'Show today\'s Health summary popup with steps, workout mins, calories burned, and BMI (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'show_weather_popup', description: 'Show live weather popup for user\'s location or a given city (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: { city: { type: 'STRING', description: 'Optional city name e.g. Delhi, Mumbai' } } } },
        { name: 'open_health_section', description: 'Navigate straight into a Health Tracker sub-section.', parameters: { type: 'OBJECT', properties: { section: { type: 'STRING', description: 'physical, workout, exercises, running, hiit, cardio, warmup, diet, or bmi' } }, required: ['section'] } },
        { name: 'set_recall_reminder', description: 'Schedule Producto AI to call the user back after minutes or at a clock time.', parameters: { type: 'OBJECT', properties: { message: { type: 'STRING' }, in_minutes: { type: 'NUMBER' }, hour: { type: 'NUMBER' }, minute: { type: 'NUMBER' } }, required: ['message'] } },
        { name: 'save_memory', description: 'Save a user habit, preference, or fact for future sessions.', parameters: { type: 'OBJECT', properties: { fact: { type: 'STRING' } }, required: ['fact'] } },
        { name: 'add_weekly_goal', description: 'Add a weekly goal.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, target_hours: { type: 'NUMBER' } }, required: ['title'] } },
        { name: 'declare_break_day', description: 'Mark today as a declared Break Day.', parameters: { type: 'OBJECT', properties: { reason: { type: 'STRING' } } } },
        { name: 'rescue_day', description: 'Shift unfinished overdue tasks into remaining free slots.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_health', description: 'Navigate to Health section.', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'show_todo', description: 'Popup all today\'s tasks as a To-Do list (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_alarms', description: 'Open Alarms & Recalls popup (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'open_sleep', description: 'Open Sleep & Powernap popup (auto-closes in 10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'add_recurring_task', description: 'Create a recurring daily/weekdays/weekends/custom-days task that auto-adds itself to today\'s planner.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' }, category: { type: 'STRING', description: 'academics, health, skills, or other' }, start_hour: { type: 'NUMBER' }, start_minute: { type: 'NUMBER' }, duration_minutes: { type: 'NUMBER' }, pattern: { type: 'STRING', description: 'daily, weekdays, weekends, or custom' }, days: { type: 'ARRAY', items: { type: 'NUMBER' }, description: '0=Sun..6=Sat for custom' }, remind: { type: 'BOOLEAN' } }, required: ['title', 'start_hour'] } },
        { name: 'list_recurring_tasks', description: 'Show all recurring tasks popup (10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'delete_recurring_task', description: 'Delete a recurring task rule by title.', parameters: { type: 'OBJECT', properties: { title: { type: 'STRING' } }, required: ['title'] } },
        { name: 'add_water', description: 'Log water intake in ml (default 250 ml = 1 glass) and show hydration popup.', parameters: { type: 'OBJECT', properties: { ml: { type: 'NUMBER' } } } },
        { name: 'show_water_popup', description: 'Show today\'s water intake popup (10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'log_weight', description: 'Log user\'s body weight in kg and show trend popup.', parameters: { type: 'OBJECT', properties: { weight_kg: { type: 'NUMBER' } }, required: ['weight_kg'] } },
        { name: 'show_weight_popup', description: 'Show weight log & trend sparkline popup (10s).', parameters: { type: 'OBJECT', properties: {} } },
        { name: 'add_note', description: 'Save a quick note / brain dump (separate from timed tasks).', parameters: { type: 'OBJECT', properties: { text: { type: 'STRING' } }, required: ['text'] } },
        { name: 'show_notes', description: 'Show Quick Notes popup (10s).', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } } } },
        { name: 'delete_note', description: 'Delete a note matching keyword.', parameters: { type: 'OBJECT', properties: { query: { type: 'STRING' } }, required: ['query'] } },
        { name: 'disconnect_live', description: 'Stop Gemini Live.', parameters: { type: 'OBJECT', properties: {} } }
    ];

    function executeTool(name, args) {
        args = args || {};
        try {
            switch (name) {
                case 'add_task': {
                    const h = isNaN(Number(args.start_hour)) ? ((new Date().getHours() + 1) % 24) : Math.max(0, Math.min(23, Number(args.start_hour)));
                    const m = isNaN(Number(args.start_minute)) ? 0 : Math.max(0, Math.min(59, Number(args.start_minute)));
                    const dur = Math.max(5, Math.min(480, Number(args.duration_minutes) || 60));
                    const startMin = h * 60 + m;
                    if (!args.force) {
                        const conflicts = findCollisions(startMin, dur);
                        if (conflicts.length > 0) {
                            const c = conflicts[0];
                            const nextSlot = findNextFreeSlot(startMin, dur);
                            const titleVal = args.title || 'Session';
                            const catVal = args.category || 'other';
                            const remVal = args.remind !== false;
                            openActionPopup('Time Collision Detected', `
                                <div class="hud-list-card" style="border-color:rgba(244,114,182,0.55);">
                                    <strong style="color:#f9a8d4;">Overlaps with "${esc(c.title)}"</strong>
                                    <div style="font-size:0.74rem;color:var(--muted);margin-top:4px;">Existing: ${esc(c.timeDisplayStr || fmtMins12h(c.startMin || 0))}</div>
                                    <div style="font-size:0.74rem;color:var(--cyan);margin-top:2px;">Requested: ${fmtMins12h(startMin)} - ${fmtMins12h(startMin + dur)}</div>
                                    ${nextSlot ? `<div style="font-size:0.74rem;color:#c4b5fd;margin-top:6px;">Next free slot: <strong>${esc(nextSlot.timeDisplayStr)}</strong></div>` : ''}
                                </div>
                                ${nextSlot ? `<button type="button" class="hud-btn primary full" id="cfBookNext">Book ${esc(fmtMins12h(nextSlot.startMin))}</button>` : ''}
                            `, DEFAULT_POPUP_MS, (b) => {
                                const btn = b.querySelector('#cfBookNext');
                                if (btn && nextSlot) btn.onclick = () => {
                                    const nt = addTaskQuick({ title: titleVal, category: catVal, startMin: nextSlot.startMin, durationMins: dur, reminder: remVal });
                                    showTaskSavedPopup('Task Scheduled', nt);
                                };
                            });
                            return {
                                ok: false, collision: true, conflictingTask: c.title,
                                time: c.timeDisplayStr || fmtMins12h(c.startMin || 0),
                                nextFreeSlot: nextSlot ? nextSlot.timeDisplayStr : null,
                                nextFreeHour: nextSlot ? nextSlot.hour : null,
                                nextFreeMinute: nextSlot ? nextSlot.minute : null,
                                message: `Overlaps with ${c.title} (${c.timeDisplayStr})${nextSlot ? `. Next free slot is ${nextSlot.timeDisplayStr}.` : ''}`
                            };
                        }
                    }
                    const t = addTaskQuick({
                        title: args.title || 'Session',
                        category: args.category || 'other',
                        startMin,
                        durationMins: dur,
                        reminder: args.remind !== false
                    });
                    showTaskSavedPopup('Task Scheduled', t);
                    return { ok: true, scheduled: t.title, time: t.timeDisplayStr, reminder: t.reminder };
                }
                case 'edit_task': {
                    const updates = {};
                    if (args.new_title) updates.title = args.new_title;
                    if (args.category) updates.category = args.category;
                    if (typeof args.new_hour === 'number' && !isNaN(args.new_hour)) {
                        const nh = Math.max(0, Math.min(23, args.new_hour));
                        const nm = (typeof args.new_minute === 'number' && !isNaN(args.new_minute)) ? Math.max(0, Math.min(59, args.new_minute)) : 0;
                        updates.startMin = nh * 60 + nm;
                    }
                    if (typeof args.new_duration_minutes === 'number' && !isNaN(args.new_duration_minutes)) {
                        updates.durationMins = args.new_duration_minutes;
                    }
                    if (typeof args.remind === 'boolean') updates.reminder = args.remind;
                    if (args.force) updates.force = true;
                    const res = editTask(args.target_title || '', updates);
                    if (res.collision) {
                        openActionPopup('Time Collision Detected', `
                            <div class="hud-list-card" style="border-color:rgba(244,114,182,0.55);">
                                <strong style="color:#f9a8d4;">Overlaps with "${esc(res.conflictingTask)}"</strong>
                                <div style="font-size:0.74rem;color:var(--muted);margin-top:4px;">Slot already used: ${esc(res.time)}</div>
                                ${res.nextFreeSlot ? `<div style="font-size:0.74rem;color:#c4b5fd;margin-top:6px;">Next free slot: <strong>${esc(res.nextFreeSlot)}</strong></div>` : ''}
                            </div>
                            ${res.nextFreeSlot ? `<button type="button" class="hud-btn primary full" id="efBookNext">Move to ${esc(fmtMins12h(res.nextFreeStartMin))}</button>` : ''}
                        `, DEFAULT_POPUP_MS, (b) => {
                            const btn = b.querySelector('#efBookNext');
                            if (btn && res.nextFreeStartMin !== null) btn.onclick = () => {
                                const moved = editTask(args.target_title || '', Object.assign({}, updates, { startMin: res.nextFreeStartMin, force: true }));
                                if (moved.ok) showTaskSavedPopup('Task Rescheduled', moved.task);
                            };
                        });
                        return res;
                    }
                    if (!res.ok) return res;
                    showTaskSavedPopup('Task Updated', res.task);
                    return { ok: true, updated: res.task.title, time: res.task.timeDisplayStr, reminder: res.task.reminder };
                }
                case 'check_conflicts': {
                    const h = isNaN(Number(args.start_hour)) ? 0 : Math.max(0, Math.min(23, Number(args.start_hour)));
                    const m = isNaN(Number(args.start_minute)) ? 0 : Math.max(0, Math.min(59, Number(args.start_minute)));
                    const dur = Math.max(5, Math.min(480, Number(args.duration_minutes) || 60));
                    const conflicts = findCollisions(h * 60 + m, dur);
                    return { ok: true, collision: conflicts.length > 0, conflicts: conflicts.map(c => ({ title: c.title, time: c.timeDisplayStr || fmtMins12h(c.startMin || 0) })) };
                }
                case 'delete_task': {
                    const target = String(args.title || '').toLowerCase();
                    const found = getTasks().find(x => (x.title || '').toLowerCase().includes(target));
                    if (found) {
                        deleteTaskById(found.id);
                        openActionPopup('Task Removed', `<div class="hud-list-card"><strong>${esc(found.title)}</strong><div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">Removed from today's schedule.</div></div>`, DEFAULT_POPUP_MS);
                        return { ok: true, deleted: found.title };
                    }
                    return { ok: false, message: 'Not found' };
                }
                case 'open_add_task': {
                    const ph = (typeof args.prefill_hour === 'number' && !isNaN(args.prefill_hour)) ? Math.max(0, Math.min(23, args.prefill_hour)) : null;
                    const pm = (typeof args.prefill_minute === 'number' && !isNaN(args.prefill_minute)) ? Math.max(0, Math.min(59, args.prefill_minute)) : 0;
                    openAddTaskDialog(ph !== null ? (ph * 60 + pm) : undefined);
                    return { ok: true };
                }
                case 'add_diet': {
                    let payload = args;
                    if (!Number(args.calories) && args.food_name) {
                        const off = lookupFoodOffline(args.food_name);
                        if (off) payload = Object.assign({}, off, args, { calories: off.calories, protein: off.protein, carbs: off.carbs, fat: off.fat });
                    }
                    const entry = addDietEntry(payload);
                    if (!entry) return { ok: false, error: 'Missing food_name' };
                    showDietPopup({ autoCloseMs: DEFAULT_POPUP_MS, highlight: entry.name });
                    return { ok: true, logged: entry.name, calories: entry.calories, protein: entry.protein, carbs: entry.carbs, fat: entry.fat };
                }
                case 'show_diet_popup': showDietPopup({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true };
                case 'show_calories_popup': showCaloriesPopup({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, ...getCalorieStats() };
                case 'show_health_popup': showHealthPopup({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, ...getHealth(), caloriesBurned: getCalorieStats().burned };
                case 'show_weather_popup': showWeatherPopup(args.city || '', { autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, city: args.city || localStorage.getItem(KEYS.CITY) || 'auto' };
                case 'open_health_section': {
                    const allowed = ['physical', 'workout', 'exercises', 'running', 'hiit', 'cardio', 'warmup', 'diet', 'bmi'];
                    const sec = allowed.includes(String(args.section || '').toLowerCase()) ? String(args.section).toLowerCase() : 'physical';
                    setTimeout(() => { window.location.href = `./Features/Health_Tracker/index.html?section=${encodeURIComponent(sec)}`; }, 250);
                    return { ok: true, section: sec };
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
                    openActionPopup('Recall Scheduled', `<div class="hud-list-card"><strong>${esc(item.text)}</strong><div style="font-size:0.74rem;color:var(--cyan);margin-top:4px;">Calling at ${esc(item.label)}</div></div>`, DEFAULT_POPUP_MS);
                    return { ok: true, reminder: item.text, at: item.label };
                }
                case 'save_memory': addMemory(args.fact); showReceipt('Remembered'); return { ok: true };
                case 'add_weekly_goal': {
                    const list = getWeeklyGoals();
                    list.push({ id: 'wg_' + Date.now(), title: args.title, targetHours: Number(args.target_hours) || 5, doneHours: 0 });
                    saveWeeklyGoals(list);
                    openActionPopup('Weekly Goal Added', `<div class="hud-list-card"><strong>${esc(args.title)}</strong><div style="font-size:0.72rem;color:var(--cyan);margin-top:4px;">Target: ${Number(args.target_hours) || 5}h / week</div></div>`, DEFAULT_POPUP_MS);
                    return { ok: true };
                }
                case 'declare_break_day': declareBreakDay(args.reason || 'Recovery'); return { ok: true };
                case 'rescue_day': return { ok: true, shifted: rescueMyDay() };
                case 'open_health': setTimeout(() => { window.location.href = './Features/Health_Tracker/index.html'; }, 250); return { ok: true };
                case 'show_todo': openTodoDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true };
                case 'open_alarms': openAlarmsDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true };
                case 'open_sleep': openSleepDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true };
                case 'add_recurring_task': {
                    const h = isNaN(Number(args.start_hour)) ? 7 : Math.max(0, Math.min(23, Number(args.start_hour)));
                    const m = isNaN(Number(args.start_minute)) ? 0 : Math.max(0, Math.min(59, Number(args.start_minute)));
                    const rule = addRecurringTask({
                        title: args.title || 'Routine',
                        category: args.category || 'other',
                        startMin: h * 60 + m,
                        durationMins: Number(args.duration_minutes) || 60,
                        reminder: args.remind !== false,
                        pattern: args.pattern || 'daily',
                        days: Array.isArray(args.days) ? args.days : []
                    });
                    openRecurringDialog({ autoCloseMs: DEFAULT_POPUP_MS });
                    return { ok: true, rule: rule.title, pattern: rule.pattern, time: fmtMins12h(rule.startMin) };
                }
                case 'list_recurring_tasks': openRecurringDialog({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, count: getRecurring().length };
                case 'delete_recurring_task': {
                    const del = deleteRecurringTask(args.title || '');
                    if (!del) return { ok: false, error: 'Not found' };
                    openRecurringDialog({ autoCloseMs: DEFAULT_POPUP_MS });
                    return { ok: true, deleted: del.title };
                }
                case 'add_water': {
                    const ml = Math.max(50, Math.round(Number(args.ml) || 250));
                    const total = addWater(ml);
                    showWaterPopup({ autoCloseMs: DEFAULT_POPUP_MS, addedMl: ml });
                    return { ok: true, addedMl: ml, totalMl: total, goalMl: getWaterGoal() };
                }
                case 'show_water_popup': showWaterPopup({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, totalMl: getWaterToday(), goalMl: getWaterGoal() };
                case 'log_weight': {
                    const res = logWeight(args.weight_kg);
                    if (!res) return { ok: false, error: 'Invalid weight' };
                    showWeightPopup({ autoCloseMs: DEFAULT_POPUP_MS });
                    return { ok: true, ...res };
                }
                case 'show_weight_popup': showWeightPopup({ autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, entries: getWeightLog().length };
                case 'add_note': {
                    const n = addNote(args.text);
                    if (!n) return { ok: false, error: 'Empty note' };
                    openNotesDialog('', { autoCloseMs: DEFAULT_POPUP_MS, highlight: n.id });
                    return { ok: true, note: n.text };
                }
                case 'show_notes': openNotesDialog(args.query || '', { autoCloseMs: DEFAULT_POPUP_MS }); return { ok: true, count: getNotes().length };
                case 'delete_note': {
                    const q = String(args.query || '').toLowerCase();
                    const match = getNotes().find(n => (n.text || '').toLowerCase().includes(q));
                    if (!match) return { ok: false, error: 'Not found' };
                    deleteNote(match.id);
                    openNotesDialog('', { autoCloseMs: DEFAULT_POPUP_MS });
                    return { ok: true, deleted: match.text };
                }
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
        // Build real alternating multi-turn contents from the last 24 hours!
        recordChat24h('user', prompt);
        const raw24 = getChat24h().slice(-24);
        const contents = [];
        raw24.forEach(m => {
            if (contents.length === 0 && m.role !== 'user') return;
            if (contents.length > 0 && contents[contents.length - 1].role === m.role) {
                contents[contents.length - 1].parts[0].text += '\n' + m.text;
            } else {
                contents.push({ role: m.role, parts: [{ text: m.text }] });
            }
        });
        if (!contents.length) contents.push({ role: 'user', parts: [{ text: prompt }] });

        const body = {
            system_instruction: { parts: [{ text: buildPersonalizationPrompt(false) + '\nWhenever the user asks to add/edit/reschedule/delete a task, check conflicts, log a meal/diet, show todo/calories/diet/health/weather, set a recall reminder, add a weekly goal, or open any Health/app section, CALL the matching tool function! Remember: if adding a task and user did not say whether they want a reminder, ask first before calling add_task.' }] },
            contents,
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
            recordChat24h('model', shortDisp);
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

    // --- UNIFIED DIALOGS & 10-SECOND AUTO-DISMISS POPUP SYSTEM ---
    function openDialog(title, html, onMount, opts) {
        opts = opts || {};
        clearTimeout(modalTimerId);
        modalTimerId = null;

        const backdrop = document.getElementById('hudModalBackdrop');
        const card = backdrop ? backdrop.querySelector('.hud-modal-card') : null;
        if (card) {
            const oldBar = card.querySelector('.popup-timer-bar');
            if (oldBar) oldBar.remove();
            if (opts.autoCloseMs && opts.autoCloseMs > 0) {
                const bar = document.createElement('div');
                bar.className = 'popup-timer-bar';
                bar.style.animation = `shrinkTimer ${Math.round(opts.autoCloseMs)}ms linear forwards`;
                card.insertBefore(bar, card.firstChild);
                modalTimerId = setTimeout(closeDialog, opts.autoCloseMs);
            }
        }
        document.getElementById('hudModalTitle').textContent = title;
        const b = document.getElementById('hudModalBody');
        b.innerHTML = html;
        backdrop.classList.add('open');
        if (onMount) onMount(b);
    }
    function closeDialog() {
        clearTimeout(modalTimerId);
        modalTimerId = null;
        const backdrop = document.getElementById('hudModalBackdrop');
        if (backdrop) {
            backdrop.classList.remove('open');
            const bar = backdrop.querySelector('.popup-timer-bar');
            if (bar) bar.remove();
        }
    }

    function openActionPopup(title, html, ms, onMount) {
        openDialog(title, html, onMount, { autoCloseMs: ms || DEFAULT_POPUP_MS });
    }

    function showTaskSavedPopup(heading, t) {
        openActionPopup(heading, `
            <div class="hud-list-card" style="border-left:3px solid ${t.color || '#38bdf8'};">
                <strong style="font-size:0.95rem;">${esc(t.title)}</strong>
                <div style="font-size:0.76rem;color:var(--cyan);margin-top:4px;">${esc(t.timeDisplayStr || fmtMins12h(t.startMin || 0))} · ${t.durationMinutes || 60}m</div>
                <div style="font-size:0.72rem;color:var(--muted);margin-top:3px;">${t.reminder !== false ? '🔔 Reminder alarm ON' : '🔕 Silent (no alarm)'}</div>
            </div>
            <div style="display:flex;gap:8px;">
                <button type="button" class="hud-btn" id="tsEdit" style="flex:1;">Edit</button>
                <button type="button" class="hud-btn danger" id="tsUndo">Undo</button>
                <button type="button" class="hud-btn primary" id="tsTodo" style="flex:1;">To-Do</button>
            </div>
        `, DEFAULT_POPUP_MS, (b) => {
            b.querySelector('#tsEdit').onclick = () => openEditTaskDialog(t.id);
            b.querySelector('#tsUndo').onclick = () => { deleteTaskById(t.id); closeDialog(); showReceipt('Undone'); };
            b.querySelector('#tsTodo').onclick = () => openTodoDialog({ autoCloseMs: DEFAULT_POPUP_MS });
        });
    }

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
            <div id="atConflictBox" style="display:none;margin-bottom:8px;padding:8px 10px;border-radius:12px;border:1px solid rgba(244,114,182,0.55);background:rgba(244,114,182,0.1);font-size:0.74rem;color:#f9a8d4;"></div>
            <label class="hud-check-row"><input id="atReminder" type="checkbox" checked /><span>Remind &amp; call me at start time</span></label>
            <button type="button" class="hud-btn primary full" id="atSaveBtn">Save Task</button>
        `, (b) => {
            const tmInp = b.querySelector('#atTime');
            const durInp = b.querySelector('#atDur');
            const cfBox = b.querySelector('#atConflictBox');
            const saveBtn = b.querySelector('#atSaveBtn');
            const refreshConflicts = () => {
                const [h, m] = (tmInp.value || '09:00').split(':').map(Number);
                const dur = parseInt(durInp.value, 10) || 60;
                const conflicts = findCollisions(h * 60 + m, dur);
                if (conflicts.length) {
                    const ns = findNextFreeSlot(h * 60 + m, dur);
                    cfBox.style.display = 'block';
                    cfBox.innerHTML = `⚠ Overlaps with: ${esc(conflicts.map(c => `${c.title} (${c.timeDisplayStr || fmtMins12h(c.startMin || 0)})`).join(', '))}` +
                        (ns ? `<div style="margin-top:6px;"><button type="button" class="hud-btn" id="atUseFree" style="padding:4px 9px;font-size:0.7rem;color:#7dd3fc;">Use next free: ${esc(fmtMins12h(ns.startMin))}</button></div>` : '');
                    const uf = cfBox.querySelector('#atUseFree');
                    if (uf && ns) uf.onclick = () => {
                        tmInp.value = `${String(ns.hour).padStart(2, '0')}:${String(ns.minute).padStart(2, '0')}`;
                        refreshConflicts();
                    };
                    saveBtn.textContent = 'Save Anyway (Overlap)';
                } else {
                    cfBox.style.display = 'none';
                    saveBtn.textContent = 'Save Task';
                }
            };
            tmInp.onchange = refreshConflicts;
            durInp.oninput = refreshConflicts;
            refreshConflicts();

            saveBtn.onclick = () => {
                const title = b.querySelector('#atTitle').value.trim();
                if (!title) return;
                const [h, m] = (tmInp.value || '09:00').split(':').map(Number);
                const t = addTaskQuick({ title, category: b.querySelector('#atCat').value, startMin: h * 60 + m, durationMins: parseInt(durInp.value, 10) || 60, reminder: b.querySelector('#atReminder').checked, linkedGoalId: b.querySelector('#atGoal').value || null });
                showTaskSavedPopup('Task Added', t);
            };
        });
    }

    function openEditTaskDialog(taskId) {
        const t = getTasks().find(x => x.id === taskId);
        if (!t) return;
        const s = Number(t.startMin) || 540;
        const defStr = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
        openDialog('Edit / Reschedule', `
            <div class="hud-field"><label>Title</label><input id="etTitle" class="hud-input" value="${esc(t.title)}" /></div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Category</label><select id="etCat" class="hud-select">
                    <option value="academics" ${t.category === 'academics' ? 'selected' : ''}>Study / Work</option>
                    <option value="health" ${t.category === 'health' ? 'selected' : ''}>Health (Mandatory)</option>
                    <option value="skills" ${t.category === 'skills' ? 'selected' : ''}>Skills</option>
                    <option value="other" ${!t.category || t.category === 'other' ? 'selected' : ''}>Other</option>
                </select></div>
                <div class="hud-field"><label>Start</label><input id="etTime" type="time" class="hud-input" value="${defStr}" /></div>
            </div>
            <div class="hud-field"><label>Duration (m)</label><input id="etDur" type="number" class="hud-input" value="${t.durationMinutes || t.durationMin || 60}" min="5" max="480" /></div>
            <div id="etConflictBox" style="display:none;margin-bottom:8px;padding:8px 10px;border-radius:12px;border:1px solid rgba(244,114,182,0.55);background:rgba(244,114,182,0.1);font-size:0.74rem;color:#f9a8d4;"></div>
            <label class="hud-check-row"><input id="etReminder" type="checkbox" ${t.reminder !== false ? 'checked' : ''} /><span>Remind &amp; call me at start time</span></label>
            <div style="display:flex;gap:8px;">
                <button type="button" class="hud-btn primary" id="etSaveBtn" style="flex:1;">Update Task</button>
                <button type="button" class="hud-btn danger" id="etDelBtn">Delete</button>
            </div>
        `, (b) => {
            const tmInp = b.querySelector('#etTime');
            const durInp = b.querySelector('#etDur');
            const cfBox = b.querySelector('#etConflictBox');
            const saveBtn = b.querySelector('#etSaveBtn');
            const refreshConflicts = () => {
                const [h, m] = (tmInp.value || '09:00').split(':').map(Number);
                const dur = parseInt(durInp.value, 10) || 60;
                const conflicts = findCollisions(h * 60 + m, dur, t.id);
                if (conflicts.length) {
                    const ns = findNextFreeSlot(h * 60 + m, dur, t.id);
                    cfBox.style.display = 'block';
                    cfBox.innerHTML = `⚠ Overlaps with: ${esc(conflicts.map(c => `${c.title} (${c.timeDisplayStr || fmtMins12h(c.startMin || 0)})`).join(', '))}` +
                        (ns ? `<div style="margin-top:6px;"><button type="button" class="hud-btn" id="etUseFree" style="padding:4px 9px;font-size:0.7rem;color:#7dd3fc;">Use next free: ${esc(fmtMins12h(ns.startMin))}</button></div>` : '');
                    const uf = cfBox.querySelector('#etUseFree');
                    if (uf && ns) uf.onclick = () => {
                        tmInp.value = `${String(ns.hour).padStart(2, '0')}:${String(ns.minute).padStart(2, '0')}`;
                        refreshConflicts();
                    };
                    saveBtn.textContent = 'Update Anyway';
                } else {
                    cfBox.style.display = 'none';
                    saveBtn.textContent = 'Update Task';
                }
            };
            tmInp.onchange = refreshConflicts;
            durInp.oninput = refreshConflicts;
            refreshConflicts();

            saveBtn.onclick = () => {
                const title = b.querySelector('#etTitle').value.trim();
                if (!title) return;
                const [h, m] = (tmInp.value || '09:00').split(':').map(Number);
                const res = editTask(t.id, {
                    title,
                    category: b.querySelector('#etCat').value,
                    startMin: h * 60 + m,
                    durationMins: parseInt(durInp.value, 10) || 60,
                    reminder: b.querySelector('#etReminder').checked,
                    force: true
                });
                if (res.ok) showTaskSavedPopup('Task Updated', res.task);
            };
            b.querySelector('#etDelBtn').onclick = () => {
                deleteTaskById(t.id);
                openTodoDialog({ autoCloseMs: DEFAULT_POPUP_MS });
            };
        });
    }

    function openTodoDialog(opts) {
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
                        <div style="flex:1;min-width:0;" data-edit="${esc(t.id)}">
                            <div style="font-size:0.8rem;font-weight:700;${t.completed ? 'opacity:0.5;text-decoration:line-through;' : ''}">${esc(t.title)}</div>
                            <div style="font-size:0.66rem;color:var(--muted);">${fmtMins12h(t.startMin || 0)} · ${t.durationMinutes || 60}m ${t.reminder !== false ? '· 🔔' : ''}</div>
                        </div>
                        <button type="button" class="icon-round" data-edit="${esc(t.id)}" style="width:28px;height:28px;color:var(--cyan);" title="Edit">✎</button>
                        <button type="button" class="icon-round" data-del="${esc(t.id)}" style="width:28px;height:28px;color:var(--pink);">✕</button>
                    </div>
                `).join('')}
        `, (b) => {
            b.querySelector('#tdAdd').onclick = () => { closeDialog(); openAddTaskDialog(); };
            b.querySelector('#tdPlan').onclick = () => { window.location.href = './Features/Day Planner/planner-index.html'; };
            b.querySelectorAll('[data-chk]').forEach(el => el.onclick = () => { attemptToggleTask(el.getAttribute('data-chk')); openTodoDialog(); });
            b.querySelectorAll('[data-edit]').forEach(el => el.onclick = () => openEditTaskDialog(el.getAttribute('data-edit')));
            b.querySelectorAll('[data-del]').forEach(el => el.onclick = () => { deleteTaskById(el.getAttribute('data-del')); openTodoDialog(); });
        }, opts);
    }

    function openWeeklyGoalsDialog(opts) {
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
        }, opts);
    }

    function openAlarmsDialog(opts) {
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
        }, opts);
    }

    function openSleepDialog(opts) {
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
                openActionPopup('Powernap Started', `<div class="hud-list-card"><strong style="color:var(--cyan);">${mins} min nap</strong><div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">Producto AI will wake you at ${new Date(end).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.</div></div>`, DEFAULT_POPUP_MS);
            };
        }, opts);
    }

    // --- 10s SMART POPUPS: CALORIES · DIET · HEALTH · WEATHER ---
    function showCaloriesPopup(opts) {
        opts = opts || { autoCloseMs: DEFAULT_POPUP_MS };
        const c = getCalorieStats();
        const pct = Math.min(100, c.target > 0 ? Math.round((c.consumed / c.target) * 100) : 0);
        openDialog('Calories & Macros', `
            <div class="hud-list-card">
                <div style="display:flex;justify-content:space-between;align-items:baseline;">
                    <strong style="font-size:1.25rem;color:var(--cyan);">${c.consumed} <span style="font-size:0.78rem;color:var(--muted);">/ ${c.target} kcal</span></strong>
                    <span style="font-size:0.7rem;color:#c4b5fd;text-transform:uppercase;font-weight:700;">${esc(c.goal)}</span>
                </div>
                <div class="progress-track" style="margin:8px 0 6px;"><div class="progress-fill" style="width:${pct}%;"></div></div>
                <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--muted);">
                    <span>Remaining: <strong style="color:#eef4ff;">${c.remaining} kcal</strong></span>
                    <span>Burned: <strong style="color:#38bdf8;">${c.burned} kcal</strong></span>
                </div>
            </div>
            <div class="hud-row-2" style="grid-template-columns:repeat(3,1fr);margin-bottom:10px;">
                <div class="hud-list-card" style="margin:0;text-align:center;"><div style="font-size:0.62rem;color:var(--muted);">PROTEIN</div><strong style="color:#38bdf8;">${c.protein}g</strong></div>
                <div class="hud-list-card" style="margin:0;text-align:center;"><div style="font-size:0.62rem;color:var(--muted);">CARBS</div><strong style="color:#a78bfa;">${c.carbs}g</strong></div>
                <div class="hud-list-card" style="margin:0;text-align:center;"><div style="font-size:0.62rem;color:var(--muted);">FAT</div><strong style="color:#f9a8d4;">${c.fat}g</strong></div>
            </div>
            <div style="display:flex;gap:8px;">
                <button type="button" class="hud-btn primary" id="cpLog" style="flex:1;">+ Log Food</button>
                <button type="button" class="hud-btn" id="cpDiet" style="flex:1;">Open Diet</button>
            </div>
        `, (b) => {
            b.querySelector('#cpLog').onclick = () => openAddDietDialog();
            b.querySelector('#cpDiet').onclick = () => { window.location.href = './Features/Health_Tracker/index.html?section=diet'; };
        }, opts);
    }

    function openAddDietDialog() {
        openDialog('Log Meal / Diet', `
            <div class="hud-field"><label>Food Name (auto-fills Indian foods offline)</label><input id="dfName" class="hud-input" placeholder="e.g., 2 roti, 1 bowl dal, 3 boiled eggs" /></div>
            <div id="dfHint" style="font-size:0.68rem;color:#7dd3fc;margin:-6px 0 8px;display:none;"></div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Calories (kcal)</label><input id="dfCal" type="number" class="hud-input" placeholder="250" min="0" /></div>
                <div class="hud-field"><label>Protein (g)</label><input id="dfPro" type="number" class="hud-input" value="0" min="0" step="0.5" /></div>
            </div>
            <div class="hud-row-2">
                <div class="hud-field"><label>Carbs (g)</label><input id="dfCarb" type="number" class="hud-input" value="0" min="0" /></div>
                <div class="hud-field"><label>Fat (g)</label><input id="dfFat" type="number" class="hud-input" value="0" min="0" step="0.5" /></div>
            </div>
            <label class="hud-check-row"><input id="dfVeg" type="checkbox" checked /><span>Vegetarian</span></label>
            <button type="button" class="hud-btn primary full" id="dfSave">Save Meal</button>
        `, (b) => {
            const nameInp = b.querySelector('#dfName');
            const hint = b.querySelector('#dfHint');
            nameInp.oninput = () => {
                const match = lookupFoodOffline(nameInp.value);
                if (match) {
                    b.querySelector('#dfCal').value = match.calories;
                    b.querySelector('#dfPro').value = match.protein;
                    b.querySelector('#dfCarb').value = match.carbs;
                    b.querySelector('#dfFat').value = match.fat;
                    b.querySelector('#dfVeg').checked = match.is_veg;
                    hint.style.display = 'block';
                    hint.textContent = `Offline estimate: ${match.food_name} (${match.calories} kcal · ${match.protein}g P)`;
                } else {
                    hint.style.display = 'none';
                }
            };
            b.querySelector('#dfSave').onclick = () => {
                const name = nameInp.value.trim();
                const cal = parseFloat(b.querySelector('#dfCal').value);
                if (!name || isNaN(cal)) return;
                const entry = addDietEntry({
                    food_name: name,
                    calories: cal,
                    protein: parseFloat(b.querySelector('#dfPro').value) || 0,
                    carbs: parseFloat(b.querySelector('#dfCarb').value) || 0,
                    fat: parseFloat(b.querySelector('#dfFat').value) || 0,
                    is_veg: b.querySelector('#dfVeg').checked
                });
                if (entry) showDietPopup({ autoCloseMs: DEFAULT_POPUP_MS, highlight: entry.name });
            };
        });
    }

    function showDietPopup(opts) {
        opts = opts || { autoCloseMs: DEFAULT_POPUP_MS };
        const log = getDietLog();
        const c = getCalorieStats();
        const recent = log.slice(-6).reverse();
        openDialog("Today's Diet", `
            <div class="hud-list-card" style="display:flex;justify-content:space-between;align-items:center;">
                <span><strong style="color:var(--cyan);">${c.consumed}</strong> / ${c.target} kcal</span>
                <span style="font-size:0.7rem;color:var(--muted);">${c.protein}g P · ${c.carbs}g C · ${c.fat}g F</span>
            </div>
            ${recent.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--muted);">No meals logged yet today.</div>' :
                recent.map((m, idx) => `
                    <div class="plan-row-anim" style="animation-delay:${Math.min(idx * 45, 220)}ms;border-left-color:${opts.highlight === m.name ? '#00e5ff' : (m.isVeg === false ? '#f472b6' : '#38bdf8')};">
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:0.8rem;font-weight:700;">${esc(m.name)}</div>
                            <div style="font-size:0.66rem;color:var(--muted);">${esc(m.timestamp || '')} · ${m.protein || 0}g P · ${m.carbs || 0}g C · ${m.fat || 0}g F</div>
                        </div>
                        <strong style="color:var(--cyan);font-size:0.78rem;">${Math.round(m.calories || 0)} kcal</strong>
                    </div>
                `).join('')}
            <div style="display:flex;gap:8px;margin-top:8px;">
                <button type="button" class="hud-btn primary" id="dpAdd" style="flex:1;">+ Log Meal</button>
                <button type="button" class="hud-btn" id="dpOpen" style="flex:1;">Diet Section</button>
            </div>
        `, (b) => {
            b.querySelector('#dpAdd').onclick = () => openAddDietDialog();
            b.querySelector('#dpOpen').onclick = () => { window.location.href = './Features/Health_Tracker/index.html?section=diet'; };
        }, opts);
    }

    function showHealthPopup(opts) {
        opts = opts || { autoCloseMs: DEFAULT_POPUP_MS };
        const h = getHealth();
        const c = getCalorieStats();
        const pct = Math.min(100, Math.round((h.steps / HEALTH_MIN_STEPS) * 100));
        openDialog('Health Status', `
            <div class="hud-list-card">
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <strong style="font-size:1.1rem;color:var(--cyan);">${h.steps.toLocaleString()} steps</strong>
                    <span style="font-size:0.68rem;font-weight:800;color:${h.done ? '#38bdf8' : (h.breakToday ? '#c4b5fd' : '#f9a8d4')};">${h.gateStatus}</span>
                </div>
                <div class="progress-track" style="margin:8px 0 6px;"><div class="progress-fill" style="width:${pct}%;"></div></div>
                <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--muted);">
                    <span>Workout: <strong style="color:#eef4ff;">${h.workoutMins}m</strong></span>
                    <span>Burned: <strong style="color:#38bdf8;">${c.burned} kcal</strong></span>
                    <span>BMI: <strong style="color:#c4b5fd;">${c.bmi || '--'}</strong></span>
                </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px;">
                <button type="button" class="hud-btn" data-hsec="workout">Workout</button>
                <button type="button" class="hud-btn" data-hsec="running">Running</button>
                <button type="button" class="hud-btn" data-hsec="hiit">HIIT / Cardio</button>
                <button type="button" class="hud-btn" data-hsec="exercises">All Exercises</button>
            </div>
            <button type="button" class="hud-btn primary full" id="hpOpenAll">Open Full Health</button>
        `, (b) => {
            b.querySelectorAll('[data-hsec]').forEach(btn => btn.onclick = () => {
                window.location.href = `./Features/Health_Tracker/index.html?section=${encodeURIComponent(btn.getAttribute('data-hsec'))}`;
            });
            b.querySelector('#hpOpenAll').onclick = () => { window.location.href = './Features/Health_Tracker/index.html'; };
        }, opts);
    }

    function wmoWeatherInfo(code) {
        const map = {
            0: ['Clear sky', '☀️'], 1: ['Mostly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁️'],
            45: ['Fog', '🌫️'], 48: ['Rime fog', '🌫️'], 51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'],
            61: ['Light rain', '🌧️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 71: ['Light snow', '❄️'], 73: ['Snow', '❄️'],
            80: ['Rain showers', '🌦️'], 81: ['Heavy showers', '🌧️'], 95: ['Thunderstorm', '⛈️']
        };
        return map[code] || ['Live conditions', '🌡️'];
    }

    function weatherAdvice(tempC, code, windKmh, humidity) {
        if ([51, 53, 55, 61, 63, 65, 80, 81, 95].includes(code)) return 'Rain likely — indoor Workout/HIIT is better today. Carry an umbrella.';
        if (tempC >= 35) return 'Very hot — walk/run early morning or evening & carry extra water.';
        if (tempC >= 30) return 'Warm day — light cotton outfit & aim for +500 ml water.';
        if (tempC <= 12) return 'Chilly — layer up with a light jacket & extend your warm-up.';
        if (windKmh >= 28) return 'Windy outside — good for strength workout or sheltered jog.';
        if (humidity >= 80 && tempC >= 26) return 'Humid — pace runs lighter & stay hydrated.';
        return 'Great conditions — ideal for an outdoor run or walk!';
    }

    async function showWeatherPopup(cityOpt, opts) {
        opts = opts || { autoCloseMs: DEFAULT_POPUP_MS };
        const savedCity = String(cityOpt || localStorage.getItem(KEYS.CITY) || '').trim();
        openDialog('Weather', `
            <div id="wxBody" class="hud-list-card" style="text-align:center;color:var(--muted);">Loading live weather...</div>
            <div style="display:flex;gap:6px;">
                <input id="wxCityInp" class="hud-input" value="${esc(savedCity)}" placeholder="City (e.g., Delhi, Mumbai)" />
                <button type="button" class="hud-btn primary" id="wxGoBtn">Go</button>
            </div>
        `, (b) => {
            b.querySelector('#wxGoBtn').onclick = () => {
                const c = b.querySelector('#wxCityInp').value.trim();
                if (!c) return;
                localStorage.setItem(KEYS.CITY, c);
                showWeatherPopup(c, { autoCloseMs: DEFAULT_POPUP_MS });
            };
        }, opts);

        const renderWx = async (lat, lon, label) => {
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto`;
            const res = await fetch(url);
            const data = await res.json();
            const cur = data.current || {};
            const day = data.daily || {};
            const [desc, icon] = wmoWeatherInfo(cur.weather_code);
            const temp = Number(cur.temperature_2m || 0);
            const wind = Math.round(cur.wind_speed_10m || 0);
            const hum = cur.relative_humidity_2m ?? 50;
            const tip = weatherAdvice(temp, cur.weather_code, wind, hum);
            writeJSON(KEYS.WEATHER_CACHE, { label, temp, desc, tip, ts: Date.now() });
            const el = document.getElementById('wxBody');
            if (!el) return;
            el.style.textAlign = 'left';
            el.style.color = '#eef4ff';
            el.innerHTML = `
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <div>
                        <div style="font-size:0.72rem;color:#c4b5fd;font-weight:700;">${esc(label)}</div>
                        <div style="font-size:1.85rem;font-weight:800;color:var(--cyan);line-height:1.1;">${Math.round(temp)}°C</div>
                        <div style="font-size:0.76rem;color:var(--muted);">${desc} · Feels ${Math.round(cur.apparent_temperature || 0)}°C</div>
                    </div>
                    <div style="font-size:2.4rem;">${icon}</div>
                </div>
                <div style="margin-top:9px;padding:7px 10px;border-radius:11px;border:1px solid rgba(125,211,252,0.28);background:rgba(14,165,233,0.1);font-size:0.73rem;color:#dbeafe;">
                    <i class="fa-solid fa-lightbulb" style="color:#7dd3fc;margin-right:4px;"></i>${esc(tip)}
                </div>
                <div style="display:flex;justify-content:space-between;font-size:0.72rem;color:var(--muted);margin-top:10px;padding-top:8px;border-top:1px solid rgba(129,140,248,0.2);">
                    <span>H/L: <strong style="color:#eef4ff;">${day.temperature_2m_max ? Math.round(day.temperature_2m_max[0]) : '--'}° / ${day.temperature_2m_min ? Math.round(day.temperature_2m_min[0]) : '--'}°</strong></span>
                    <span>Humidity: <strong style="color:#38bdf8;">${hum}%</strong></span>
                    <span>Wind: <strong style="color:#c4b5fd;">${wind} km/h</strong></span>
                </div>
            `;
        };

        try {
            if (savedCity) {
                const gRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(savedCity)}&count=1`);
                const gData = await gRes.json();
                if (!gData.results || !gData.results.length) throw new Error('City not found');
                const loc = gData.results[0];
                await renderWx(loc.latitude, loc.longitude, `${loc.name}${loc.admin1 ? ', ' + loc.admin1 : ''}`);
                return;
            }
            if (navigator.geolocation) {
                navigator.geolocation.getCurrentPosition(
                    async (pos) => { try { await renderWx(pos.coords.latitude, pos.coords.longitude, 'Current Location'); } catch (e) { const el = document.getElementById('wxBody'); if (el) el.textContent = 'Could not load weather. Enter your city below.'; } },
                    () => { const el = document.getElementById('wxBody'); if (el) el.textContent = 'Enter your city below (e.g., Delhi, Mumbai).'; },
                    { timeout: 4500 }
                );
            } else {
                const el = document.getElementById('wxBody');
                if (el) el.textContent = 'Enter your city below (e.g., Delhi, Mumbai).';
            }
        } catch (err) {
            const el = document.getElementById('wxBody');
            if (el) el.textContent = (err && err.message) || 'Weather unavailable offline.';
        }
    }

    // --- NEW 10s POPUPS: RECURRING · WATER · WEIGHT TREND · QUICK NOTES ---
    function openRecurringDialog(opts) {
        const rules = getRecurring();
        const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const fmtPat = r => r.pattern === 'weekdays' ? 'Mon–Fri' : (r.pattern === 'weekends' ? 'Sat–Sun' : (r.pattern === 'custom' && r.days && r.days.length ? r.days.map(d => dayNames[d]).join(', ') : 'Every day'));
        openDialog('Recurring Tasks', `
            <div class="hud-list-card">
                <div class="hud-field" style="margin-bottom:6px;"><input id="rcName" class="hud-input" placeholder="e.g., Morning Gym, DSA Practice" /></div>
                <div class="hud-row-2" style="margin-bottom:6px;">
                    <input id="rcStart" type="time" class="hud-input" value="07:00" />
                    <input id="rcDur" type="number" class="hud-input" value="60" min="5" max="480" placeholder="mins" />
                </div>
                <div class="hud-row-2" style="margin-bottom:6px;">
                    <select id="rcPat" class="hud-select">
                        <option value="daily">Daily</option>
                        <option value="weekdays">Weekdays (Mon–Fri)</option>
                        <option value="weekends">Weekends (Sat–Sun)</option>
                    </select>
                    <select id="rcCat" class="hud-select">
                        <option value="academics">Study / Work</option>
                        <option value="health">Health</option>
                        <option value="skills">Skills</option>
                        <option value="other">Other</option>
                    </select>
                </div>
                <label class="hud-check-row" style="margin:2px 0 8px;"><input id="rcRem" type="checkbox" checked /><span>Reminder alarm</span></label>
                <button type="button" class="hud-btn primary full" id="rcAddBtn">+ Add Recurring Task</button>
            </div>
            ${rules.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--muted);">No recurring rules yet.</div>' :
                rules.map((r, idx) => `
                    <div class="plan-row-anim" style="animation-delay:${Math.min(idx * 45, 220)}ms;">
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:0.8rem;font-weight:700;">${esc(r.title)}</div>
                            <div style="font-size:0.66rem;color:var(--muted);">${fmtPat(r)} · ${fmtMins12h(r.startMin)} (${r.durationMins}m) ${r.reminder !== false ? '· 🔔' : ''}</div>
                        </div>
                        <button type="button" class="icon-round" data-rdel="${esc(r.id)}" style="width:28px;height:28px;color:var(--pink);">✕</button>
                    </div>
                `).join('')}
        `, (b) => {
            b.querySelector('#rcAddBtn').onclick = () => {
                const title = b.querySelector('#rcName').value.trim();
                if (!title) return;
                const [h, m] = (b.querySelector('#rcStart').value || '07:00').split(':').map(Number);
                addRecurringTask({
                    title,
                    category: b.querySelector('#rcCat').value,
                    startMin: h * 60 + m,
                    durationMins: parseInt(b.querySelector('#rcDur').value, 10) || 60,
                    reminder: b.querySelector('#rcRem').checked,
                    pattern: b.querySelector('#rcPat').value
                });
                openRecurringDialog();
            };
            b.querySelectorAll('[data-rdel]').forEach(btn => btn.onclick = () => {
                deleteRecurringTask(btn.getAttribute('data-rdel'));
                openRecurringDialog();
            });
        }, opts);
    }

    function showWaterPopup(opts) {
        opts = opts || { autoCloseMs: DEFAULT_POPUP_MS };
        const cur = getWaterToday();
        const goal = getWaterGoal();
        const pct = Math.min(100, Math.round((cur / goal) * 100));
        openDialog('Water Tracker', `
            <div class="hud-list-card">
                <div style="display:flex;justify-content:space-between;align-items:baseline;">
                    <strong style="font-size:1.3rem;color:var(--cyan);">${cur} <span style="font-size:0.78rem;color:var(--muted);">/ ${goal} ml</span></strong>
                    <span style="font-size:0.72rem;color:#c4b5fd;font-weight:700;">${pct}%</span>
                </div>
                <div class="progress-track" style="margin:8px 0 6px;"><div class="progress-fill" style="width:${pct}%;"></div></div>
                <div style="font-size:0.72rem;color:var(--muted);">${opts.addedMl ? `Added +${opts.addedMl} ml · ` : ''}${Math.round(cur / 250)} / ${Math.round(goal / 250)} glasses</div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin-bottom:8px;">
                <button type="button" class="hud-btn primary" data-wadd="250">+250 ml</button>
                <button type="button" class="hud-btn primary" data-wadd="500">+500 ml</button>
                <button type="button" class="hud-btn danger" data-wadd="-250">-250 ml</button>
            </div>
            <div style="display:flex;gap:6px;">
                <input id="wgMlInp" type="number" class="hud-input" value="${goal}" min="500" max="8000" step="250" />
                <button type="button" class="hud-btn" id="wgMlSave" style="white-space:nowrap;flex-shrink:0;">Set Goal</button>
            </div>
        `, (b) => {
            b.querySelectorAll('[data-wadd]').forEach(btn => btn.onclick = () => {
                const d = parseInt(btn.getAttribute('data-wadd'), 10) || 250;
                addWater(d);
                showWaterPopup({ autoCloseMs: DEFAULT_POPUP_MS, addedMl: d > 0 ? d : 0 });
            });
            b.querySelector('#wgMlSave').onclick = () => {
                setWaterGoal(parseInt(b.querySelector('#wgMlInp').value, 10) || 2500);
                showWaterPopup({ autoCloseMs: DEFAULT_POPUP_MS });
            };
        }, opts);
    }

    function showWeightPopup(opts) {
        opts = opts || { autoCloseMs: DEFAULT_POPUP_MS };
        const log = getWeightLog().slice(-14);
        const c = getCalorieStats();
        const latest = log.length ? log[log.length - 1].weight : (readJSON(KEYS.HEALTH_PROFILE, {}).weight || 70);
        const first = log.length ? log[0].weight : latest;
        const delta = Math.round((latest - first) * 10) / 10;

        let chartHtml = '<div style="font-size:0.72rem;color:var(--muted);text-align:center;padding:12px 0;">Log 2+ entries to see your trend line.</div>';
        if (log.length >= 2) {
            const vals = log.map(x => x.weight);
            const minV = Math.min(...vals) - 0.5;
            const maxV = Math.max(...vals) + 0.5;
            const span = Math.max(1, maxV - minV);
            const pts = vals.map((v, i) => {
                const x = Math.round((i / (vals.length - 1)) * 240 + 10);
                const y = Math.round(54 - ((v - minV) / span) * 44);
                return `${x},${y}`;
            }).join(' ');
            chartHtml = `<svg viewBox="0 0 260 64" style="width:100%;height:68px;display:block;">
                <defs><linearGradient id="wtGrad" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#00e5ff"/><stop offset="100%" stop-color="#a855f7"/></linearGradient></defs>
                <polyline fill="none" stroke="url(#wtGrad)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />
                ${log.map((item, i) => {
                    const x = Math.round((i / (vals.length - 1)) * 240 + 10);
                    const y = Math.round(54 - ((item.weight - minV) / span) * 44);
                    return `<circle cx="${x}" cy="${y}" r="3" fill="${i === log.length - 1 ? '#00e5ff' : '#a855f7'}" />`;
                }).join('')}
            </svg>`;
        }

        openDialog('Weight & Trend', `
            <div class="hud-list-card">
                <div style="display:flex;justify-content:space-between;align-items:baseline;">
                    <strong style="font-size:1.3rem;color:var(--cyan);">${latest} kg</strong>
                    <span style="font-size:0.72rem;color:${delta <= 0 ? '#7dd3fc' : '#f9a8d4'};font-weight:700;">${delta > 0 ? '+' : ''}${delta} kg · BMI ${c.bmi || '--'}</span>
                </div>
                ${chartHtml}
            </div>
            <div style="display:flex;gap:6px;">
                <input id="wtInp" type="number" step="0.1" min="20" max="350" class="hud-input" placeholder="e.g., 71.4" value="${latest}" />
                <button type="button" class="hud-btn primary" id="wtSave" style="white-space:nowrap;flex-shrink:0;">Log Weight</button>
            </div>
        `, (b) => {
            b.querySelector('#wtSave').onclick = () => {
                const v = parseFloat(b.querySelector('#wtInp').value);
                if (logWeight(v)) showWeightPopup({ autoCloseMs: DEFAULT_POPUP_MS });
            };
        }, opts);
    }

    function openNotesDialog(query, opts) {
        opts = opts || {};
        const q = String(query || '').toLowerCase().trim();
        const all = getNotes();
        const filtered = q ? all.filter(n => (n.text || '').toLowerCase().includes(q)) : all;
        openDialog('Quick Notes', `
            <div style="display:flex;gap:6px;margin-bottom:10px;">
                <input id="ntNew" class="hud-input" placeholder="Note something quickly..." />
                <button type="button" class="hud-btn primary" id="ntAdd">Save</button>
            </div>
            ${all.length > 3 ? `<div class="hud-field" style="margin-bottom:8px;"><input id="ntSearch" class="hud-input" value="${esc(query || '')}" placeholder="Search notes..." /></div>` : ''}
            ${filtered.length === 0 ? '<div class="hud-list-card" style="text-align:center;color:var(--muted);">No notes saved yet.</div>' :
                filtered.slice(0, 12).map((n, idx) => `
                    <div class="plan-row-anim" style="animation-delay:${Math.min(idx * 40, 200)}ms;border-left-color:${opts.highlight === n.id ? '#00e5ff' : '#8b5cf6'};">
                        <div style="flex:1;min-width:0;">
                            <div style="font-size:0.8rem;font-weight:600;word-break:break-word;">${esc(n.text)}</div>
                            <div style="font-size:0.64rem;color:var(--muted);">${esc(n.at)}</div>
                        </div>
                        <button type="button" class="icon-round" data-ndel="${esc(n.id)}" style="width:26px;height:26px;color:var(--pink);">✕</button>
                    </div>
                `).join('')}
        `, (b) => {
            b.querySelector('#ntAdd').onclick = () => {
                const txt = b.querySelector('#ntNew').value.trim();
                if (!txt) return;
                const n = addNote(txt);
                openNotesDialog('', { highlight: n ? n.id : null });
            };
            const s = b.querySelector('#ntSearch');
            if (s) s.onkeydown = (e) => { if (e.key === 'Enter') openNotesDialog(s.value); };
            b.querySelectorAll('[data-ndel]').forEach(btn => btn.onclick = () => {
                deleteNote(btn.getAttribute('data-ndel'));
                openNotesDialog(query || '');
            });
        }, opts);
    }

    function openSettingsDialog() {
        const p = getProfile();
        const curKey = localStorage.getItem('chronocoach_gemini_key') || '';
        const wakeOn = localStorage.getItem('producto_ai_wake_enabled') === 'true';
        const savedVoice = localStorage.getItem('producto_ai_voice_name') || '';
        const savedEngine = localStorage.getItem('producto_ai_voice_engine') || 'charon';
        const savedLang = localStorage.getItem(KEYS.VOICE_LANG) || 'en-IN';
        const savedCity = localStorage.getItem(KEYS.CITY) || '';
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
                <div class="hud-field"><label>Voice Language</label>
                    <select id="setLang" class="hud-select">
                        <option value="en-IN" ${savedLang === 'en-IN' ? 'selected' : ''}>English + Hinglish</option>
                        <option value="hi-IN" ${savedLang === 'hi-IN' ? 'selected' : ''}>Hindi (हिन्दी)</option>
                        <option value="en-US" ${savedLang === 'en-US' ? 'selected' : ''}>English (US)</option>
                    </select>
                </div>
                <div class="hud-field"><label>Weather City</label><input id="setCity" class="hud-input" value="${esc(savedCity)}" placeholder="Delhi / Auto GPS" /></div>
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
            <div class="hud-list-card">
                <div style="font-size:0.68rem;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px;">Backup &amp; Restore (JSON)</div>
                <label class="hud-check-row" style="margin:0 0 8px;"><input id="setBackupKey" type="checkbox" /><span>Include API key in export (off by default)</span></label>
                <div style="display:flex;gap:8px;">
                    <button type="button" class="hud-btn" id="setExportBtn" style="flex:1;">Export Backup</button>
                    <button type="button" class="hud-btn" id="setImportBtn" style="flex:1;">Import Backup</button>
                    <input type="file" id="setImportFile" accept=".json,application/json" style="display:none;" />
                </div>
            </div>
            <div style="display:flex;gap:8px;margin-bottom:8px;">
                <button type="button" class="hud-btn" id="setClear24h" style="flex:1;">Clear 24h Chat (${getChat24h().length})</button>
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
            b.querySelector('#setClear24h').onclick = () => { clearChat24h(); toast('24h history cleared'); openSettingsDialog(); };
            b.querySelector('#setExportBtn').onclick = () => {
                const inc = !!b.querySelector('#setBackupKey').checked;
                const r = exportBackupJson(inc);
                openActionPopup('Backup Exported', `<div class="hud-list-card"><strong>${r.count} items saved</strong><div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">API key ${inc ? 'included' : 'excluded for safety'}.</div></div>`, DEFAULT_POPUP_MS);
            };
            const impFile = b.querySelector('#setImportFile');
            b.querySelector('#setImportBtn').onclick = () => impFile.click();
            impFile.onchange = () => {
                const f = impFile.files && impFile.files[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => {
                    try {
                        const r = importBackupJson(String(reader.result || ''));
                        openActionPopup('Backup Restored', `<div class="hud-list-card"><strong>${r.restored} items restored</strong><div style="font-size:0.72rem;color:var(--muted);margin-top:4px;">Your tasks, goals, diet, water, weight, notes &amp; memory are back.</div></div>`, DEFAULT_POPUP_MS);
                    } catch (err) {
                        toast('Invalid backup file');
                    }
                };
                reader.readAsText(f);
            };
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

                const langVal = b.querySelector('#setLang').value || 'en-IN';
                localStorage.setItem(KEYS.VOICE_LANG, langVal);
                if (window.NativeBridge && window.NativeBridge.setVoiceLanguage) window.NativeBridge.setVoiceLanguage(langVal);
                localStorage.setItem(KEYS.CITY, b.querySelector('#setCity').value.trim());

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
        const wc = document.getElementById('mtWaterCount');
        if (wc) wc.textContent = `${getWaterToday()} ml`;
        const wv = document.getElementById('mtWeightVal');
        if (wv) {
            const wl = getWeightLog();
            const curW = wl.length ? wl[wl.length - 1].weight : (readJSON(KEYS.HEALTH_PROFILE, {}).weight || '--');
            wv.textContent = `${curW} kg`;
        }
        const nc = document.getElementById('mtNotesCount');
        if (nc) nc.textContent = `${getNotes().length} notes`;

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
        const mtRec = document.getElementById('mtRecurring'); if (mtRec) mtRec.onclick = () => { closeMenu(); openRecurringDialog(); };
        document.getElementById('mtWeekly').onclick = () => { closeMenu(); openWeeklyGoalsDialog(); };
        const mtWat = document.getElementById('mtWater'); if (mtWat) mtWat.onclick = () => { closeMenu(); showWaterPopup(); };
        const mtWgt = document.getElementById('mtWeight'); if (mtWgt) mtWgt.onclick = () => { closeMenu(); showWeightPopup(); };
        const mtNot = document.getElementById('mtNotes'); if (mtNot) mtNot.onclick = () => { closeMenu(); openNotesDialog(); };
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
        const ws15 = document.getElementById('webCallSnooze15');
        if (ws15) ws15.onclick = () => {
            const rsn = document.getElementById('webCallReason').textContent || 'Check-in';
            stopWebCall();
            addRecallReminder(rsn, Date.now() + 15 * 60000, 'in 15m');
            applyCallActionObj({ action: 'snooze', minutes: 15, reason: rsn });
        };
        const ws30 = document.getElementById('webCallSnooze30');
        if (ws30) ws30.onclick = () => {
            const rsn = document.getElementById('webCallReason').textContent || 'Check-in';
            stopWebCall();
            addRecallReminder(rsn, Date.now() + 30 * 60000, 'in 30m');
            applyCallActionObj({ action: 'snooze', minutes: 30, reason: rsn });
        };
        const wDone = document.getElementById('webCallDoneBtn');
        if (wDone) wDone.onclick = () => {
            const rsn = document.getElementById('webCallReason').textContent || 'Check-in';
            stopWebCall();
            applyCallActionObj({ action: 'done', reason: rsn });
        };
        const wSkip = document.getElementById('webCallSkipBtn');
        if (wSkip) wSkip.onclick = () => {
            const rsn = document.getElementById('webCallReason').textContent || 'Check-in';
            stopWebCall();
            applyCallActionObj({ action: 'skip', reason: rsn });
        };

        // Sync saved key & voice language to native prefs
        const k = localStorage.getItem('chronocoach_gemini_key') || '';
        if (k && window.NativeBridge && window.NativeBridge.saveGeminiKeyNative) window.NativeBridge.saveGeminiKeyNative(k);
        const savedLang = localStorage.getItem(KEYS.VOICE_LANG) || 'en-IN';
        if (window.NativeBridge && window.NativeBridge.setVoiceLanguage) window.NativeBridge.setVoiceLanguage(savedLang);

        applyRecurringTasksForToday();
        drainCallActions();
        renderAll();
        document.addEventListener('visibilitychange', () => { if (!document.hidden) drainCallActions(); });
        const params = new URLSearchParams(window.location.search || '');
        if (params.get('autoLive') === '1' && window.ProductoLive) {
            setTimeout(() => window.ProductoLive.startLive(params.get('callReason') || 'Morning check-in'), 300);
        }
        window.addEventListener('storage', renderAll);
    }

    window.ProductoCore = {
        TOOL_DECLARATIONS, executeTool,
        getChat24h, recordChat24h, clearChat24h,
        getProfile, saveProfile, addMemory, buildPersonalizationPrompt,
        getTasks, addTaskQuick, editTask, findCollisions, findNextFreeSlot, deleteTaskById, getWeeklyGoals, saveWeeklyGoals,
        getRecurring, addRecurringTask, deleteRecurringTask, applyRecurringTasksForToday,
        getDietLog, getCalorieStats, addDietEntry, lookupFoodOffline,
        getWaterToday, getWaterGoal, addWater,
        getWeightLog, logWeight,
        getNotes, addNote, deleteNote,
        exportBackupJson, importBackupJson, drainCallActions, weatherAdvice,
        getHealth, declareBreakDay, addRecallReminder, getRecalls, rescueMyDay,
        handleInput, setHeroText, setStatePill, showReceipt,
        openMenu, closeMenu, openDialog, closeDialog, openActionPopup,
        openTodoDialog, openAddTaskDialog, openEditTaskDialog, openRecurringDialog,
        openAddDietDialog, showCaloriesPopup, showDietPopup, showHealthPopup, showWeatherPopup,
        showWaterPopup, showWeightPopup, openNotesDialog,
        openWeeklyGoalsDialog, openAlarmsDialog, openSleepDialog, openSettingsDialog,
        triggerCallingBanner, renderAll, toast
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
