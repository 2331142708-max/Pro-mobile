'use strict';
// Research-only paper signal. Heuristic score, not a probability.
const MODEL = 'V9-FLOW-U-3';
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sum = (s, from, to) => { var _a, _b; let buy = 0, sell = 0, n = 0, first = null, last = null, hi = 0, lo = Infinity, largeBuy = 0, largeSell = 0; for (let k = from; k < to; k += 1000) {
    const b = s.bins.get(k);
    if (!b)
        continue;
    buy += b[0];
    sell += b[1];
    n += b[2];
    first !== null && first !== void 0 ? first : (first = b[3]);
    last = b[4];
    hi = Math.max(hi, (_a = b[5]) !== null && _a !== void 0 ? _a : b[4]);
    lo = Math.min(lo, (_b = b[6]) !== null && _b !== void 0 ? _b : b[4]);
    largeBuy += b[7] || 0;
    largeSell += b[8] || 0;
} const total = buy + sell; return { buy, sell, n, first, last, hi, lo, total, imb: total ? (buy - sell) / total : 0, ret: first && last ? (last / first - 1) : 0, largeBuy, largeSell }; };
function plan(s, now, fresh, end) {
    if (!fresh || s.first === null || s.first > end - 180000)
        return { state: 'waiting', reason: '成交断档/正在积累180秒' };
    const q = s.book;
    if (!q || now - q.at > 2000 || now - q.at < -2000)
        return { state: 'waiting', reason: '盘口待更新' };
    const mid = (q.bid + q.ask) / 2, spread = (q.ask - q.bid) / mid;
    if (!Number.isFinite(spread) || spread < 0 || spread > 0.001)
        return { state: 'waiting', reason: '价差过大或异常' };
    const a = sum(s, end - 10000, end), b = sum(s, end - 30000, end), c = sum(s, end - 60000, end), p = sum(s, end - 60000, end - 30000), base = sum(s, end - 180000, end - 60000);
    if (a.n < 8 || b.n < 25 || c.n < 45 || base.n < 60 || !base.total || !b.total || !p.total)
        return { state: 'waiting', reason: '有效成交样本不足' };
    const ranges = [];
    for (let t = end - 60000; t < end; t += 5000) {
        const w = sum(s, t, t + 5000);
        if (w.first && w.last)
            ranges.push((w.hi - w.lo) / w.first);
    }
    if (ranges.length < 8)
        return { state: 'waiting', reason: '短窗波动样本不足' };
    ranges.sort((a, b) => a - b);
    const vol = ranges[Math.floor(ranges.length / 2)], risk = Math.max(0.0015, vol * 2.5, spread * 3), cost = 0.001 + spread + 0.0004;
    if (risk > 0.012)
        return { state: 'waiting', reason: '波动过大' };
    const rel = b.total / (base.total / 4), bookImb = (q.bq - q.aq) / (q.bq + q.aq), flowAccel = a.imb - b.imb, flowChange = b.imb - p.imb;
    const scores = [1, -1].map(d => {
        const flow = clamp((d * b.imb - .12) / .35) * 25, short = clamp((d * a.imb - .12) / .40) * 15, price = clamp(d * b.ret / Math.max(vol * 3, .001)) * 20, accel = clamp((d * flowAccel + .05) / .30) * 10, confirm = clamp((d * c.imb + .04) / .32) * 10, volume = clamp((rel - 1) / 1.5) * 10, book = clamp((d * bookImb + .05) / .45) * 10;
        const adverse = d * b.ret <= 0 || d * a.ret < -Math.max(vol, .0003) || d * b.imb < .16 || d * a.imb < .12 || d * c.imb < .03 || d * bookImb < -.18 || rel < 1.05 || d * flowChange < -.25 || Math.abs(b.ret) > Math.max(.008, vol * 9);
        return { d, score: Math.round(flow + short + price + accel + confirm + volume + book), adverse };
    }).sort((x, y) => y.score - x.score);
    const x = scores[0];
    if (x.adverse || x.score < 72 || x.score - scores[1].score < 22)
        return { state: 'waiting', reason: '订单流与价格未形成一致优势', score: x.score };
    const entry = x.d === 1 ? q.ask : q.bid, stop = entry * (1 - x.d * risk), target = entry * (1 + x.d * (risk * 1.5 + cost * 2.5));
    const hold = x.score >= 85 ? 60 : 90;
    return { state: 'candidate', direction: x.d === 1 ? 'up' : 'down', score: x.score, entry, stop, target, hold, costPct: cost * 100, reason: '短窗资金/价格/盘口共振', observedLow: c.lo, observedHigh: c.hi, metrics: { buyShare: (b.imb + 1) / 2, rel, bookImb, cvd: b.buy - b.sell, accel: flowAccel, vol } };
}
function updatePaper(s, now, fresh, end) {
    let old = s.paper;
    const q = s.book;
    const bookFresh = q && now - q.at >= -2000 && now - q.at <= 2000;
    if (old && old.state === 'active') {
        if (!fresh || !bookFresh) {
            s.paper = null;
            s.pending = null;
            s.cooldown = now + 15000;
            return { state: 'waiting', reason: '数据断档，模拟结果无效' };
        }
        const px = old.direction === 'up' ? q.bid : q.ask, d = old.direction === 'up' ? 1 : -1;
        if (d * (px - old.stop) <= 0 || d * (px - old.target) >= 0 || now >= old.expiresAt) {
            s.paper = null;
            s.pending = null;
            s.cooldown = now + 15000;
            return { state: 'waiting', reason: '模拟观察已结束 · 冷却15秒' };
        }
        return { ...old, remaining: Math.max(0, Math.ceil((old.expiresAt - now) / 1000)) };
    }
    if (now < (s.cooldown || 0))
        return { state: 'waiting', reason: '冷却中' };
    const x = plan(s, now, fresh, end);
    if (x.state !== 'candidate') {
        s.pending = null;
        return x;
    }
    if (!s.pending || s.pending.direction !== x.direction) {
        s.pending = { direction: x.direction, at: now };
        return { ...x, state: 'waiting', reason: '方向复核中（3秒）' };
    }
    if (now - s.pending.at < 3000)
        return { ...x, state: 'waiting', reason: '方向复核中（3秒）' };
    s.paper = { ...x, state: 'active', at: now, expiresAt: now + x.hold * 1000, remaining: x.hold };
    s.pending = null;
    return s.paper;
}
function createExtremeScanner({ clock = Date.now, makeSocket = url => new WebSocket(url), log = () => { }, fetcher = globalThis.fetch } = {}) {
    const venues = [{ id: 'binance', label: '币安U本位', rest: 'https://fapi.binance.com/fapi/v1/exchangeInfo', base: 'wss://fstream.binance.com', prefix: '' }];
    const states = new Map(), groups = new Map();
    // Independently compare Binance server time with the local clock. Never infer clock offset from delayed WebSocket messages.
    let sync = null, syncBusy = false, syncNext = 0, syncError = '正在校时', syncEpoch = 0;
    const mono = () => performance.now();
    function clockReady() { return !!sync && mono()-sync.mono < 90000 && Math.abs((clock()-sync.local)-(mono()-sync.mono)) < 500; }
    function exchangeNow(local=clock()) { return local + (sync ? sync.offset : 0); }
    function freshness() { return 2000 - (sync ? sync.uncertainty : 2000); }
    function resetTimeData() {
        for (const s of states.values()) { reset(s); s.book=null; s.mark=null; s.markTime=null; }
        quotes.clear(); cache=null;
    }
    async function calibrate() {
        if (syncBusy || !active) return;
        syncBusy=true; const epoch=syncEpoch; const samples=[];
        try {
            for (let i=0;i<3;i++) {
                const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),3500);
                const a=clock(), p=mono();
                try {
                    const r=await fetcher('https://fapi.binance.com/fapi/v1/time',{signal:ctrl.signal,cache:'no-store',headers:{'Cache-Control':'no-cache'}});
                    if(!r.ok) throw Error('HTTP '+r.status);
                    const d=await r.json(), b=clock(), q=mono(), rtt=q-p, t=+d.serverTime;
                    if(Number.isFinite(t)&&t>0&&rtt>=0&&rtt<=800&&Math.abs((b-a)-rtt)<100) samples.push({offset:t-(a+b)/2,rtt,uncertainty:Math.ceil(rtt/2)+50});
                } catch(e) { syncError=String(e.message||e).slice(0,100); }
                finally { clearTimeout(timer); }
            }
            if(!active||epoch!==syncEpoch) return;
            samples.sort((a,b)=>a.rtt-b.rtt);
            if(samples.length<2||!samples.slice(1).some(v=>Math.abs(v.offset-samples[0].offset)<=v.uncertainty+samples[0].uncertainty)) throw Error('校时样本不一致或往返延迟过高');
            const best=samples[0], resetNeeded=!clockReady()||Math.abs(best.offset-sync.offset)>250;
            sync={offset:best.offset,uncertainty:best.uncertainty,rtt:best.rtt,local:clock(),mono:mono()}; syncError='';
            if(resetNeeded) resetTimeData();
            log('FLOWALL clock offset='+Math.round(best.offset)+'ms rtt='+Math.round(best.rtt)+'ms');
        } catch(e) { if(epoch===syncEpoch) syncError=String(e.message||e).slice(0,100); }
        finally { if(epoch===syncEpoch) {syncBusy=false;syncNext=clock()+(clockReady()?20000:5000);} }
    }
    let timer = null, active = false, loading = false, cache = null, computed = 0, nextCatalog = 0, markSocket = null, markAt = 0, markNext = 0, markFail = 0;
    let restBusy = false, restNext = 0, restError = '', restAt = 0, generation = 0; const quotes = new Map();
    const state = (v, x) => ({ symbol: v.prefix + x.symbol, raw: x.symbol, venue: v.id, unit: x.quoteAsset || 'USD', size: v.id === 'coin' ? +x.contractSize : 0, bins: new Map(), first: null, last: null, id: null, event: null, received: null, gaps: 0, book: null, mark: null, markTime: null, connectedAt: null, paper: null, pending: null, cooldown: 0, price: null, lag: null, lagSeenLocal: null, observedLag: null, tradeOnline: false, bookOnline: false, prune: 0, view: null });
    function reset(s) { s.bins.clear(); s.first = null; s.last = null; s.id = null; s.event = null; s.received = null; s.price = null; s.lag = null; s.paper = null; s.pending = null; s.view = null; s.prune = 0; s.connectedAt = null; }
    function invalidate(g) { for (const s of g.members) {
        if (g.kind === 'trade') {
            s.tradeOnline = false;
            reset(s);
        }
        else {
            s.bookOnline = false;
            s.book = null;
            s.paper = null;
            s.pending = null;
        }
    } }
    function disconnect(g, retry = true) { const w = g.ws; g.ws = null; invalidate(g); g.next = retry ? clock() + Math.min(30000, 1000 * 2 ** Math.min(g.fail++, 5)) + Math.random() * 500 : Infinity; try {
        w === null || w === void 0 ? void 0 : w.close();
    }
    catch { } }
    function trade(s, p, now) {
        var _a, _b;
        const t = +p.T, e = +p.E, px = +p.p, q = +p.q, id = +p.a, amount = s.venue === 'coin' ? q * s.size : px * q;
        if (p.e !== 'aggTrade' || !Number.isSafeInteger(id) || ![t, e, px, q, amount].every(Number.isFinite) || px <= 0 || q <= 0 || amount <= 0 || typeof p.m !== 'boolean' || t > now + 2000 || e > now + 2000)
            return;
        if (s.id !== null && id <= s.id)
            return;
        if (s.id !== null && (id !== s.id + 1 || t < s.last)) {
            s.gaps++;
            reset(s);
        }
        s.tradeOnline = true;
        (_a = s.connectedAt) !== null && _a !== void 0 ? _a : (s.connectedAt = now);
        s.id = id;
        (_b = s.first) !== null && _b !== void 0 ? _b : (s.first = t);
        s.last = t;
        s.event = e;
        s.received = now;
        s.price = px;
        s.lag = now - e;
        const k = Math.floor(t / 1000) * 1000;
        let b = s.bins.get(k);
        if (!b) {
            b = [0, 0, 0, px, px, px, px, 0, 0];
            s.bins.set(k, b);
        }
        b[p.m ? 1 : 0] += amount;
        b[2]++;
        b[4] = px;
        b[5] = Math.max(b[5], px);
        b[6] = Math.min(b[6], px);
        if (amount >= 100000)
            b[p.m ? 8 : 7] += amount;
        if (k > s.prune) {
            s.prune = k;
            for (const x of s.bins.keys()) {
                if (x < k - 185000)
                    s.bins.delete(x);
                else
                    break;
            }
        }
    }
    function book(s, p, now) { var _a; const bid = +p.b, ask = +p.a, bq = +p.B, aq = +p.A, at = +p.E; if (![bid, ask, bq, aq, at].every(Number.isFinite) || bid <= 0 || ask < bid || bq <= 0 || aq <= 0 || Math.abs(now - at) > 2000 || at < (((_a = s.book) === null || _a === void 0 ? void 0 : _a.at) || 0))
        return; s.bookOnline = true; s.book = { bid, ask, bq, aq, at }; }
    function connect(g, now) { try {
        const route = g.venue.id === 'coin' ? '' : g.kind === 'trade' ? '/market' : '/public';
        const suffix = g.kind === 'trade' ? '@aggTrade' : '@bookTicker';
        const w = makeSocket(g.venue.base + route + '/stream?streams=' + g.members.map(s => encodeURIComponent(s.raw.toLowerCase()) + suffix).join('/'));
        g.ws = w;
        g.at = now;
        w.addEventListener('open', () => { if (!active || g.ws !== w)
            return; g.at = clock(); if (g.kind === 'trade')
            for (const s of g.members) {
                s.tradeOnline = true;
                s.connectedAt = clockReady() ? exchangeNow() : null;
            } });
        const lookup = new Map(g.members.map(s => [s.raw, s]));
        w.addEventListener('message', ev => { if (!active || g.ws !== w)
            return; try {
            const raw = JSON.parse(ev.data), p = raw.data || raw, s = lookup.get(p.s);
            if (!s)
                return;
            const t = clock();
            g.at = t;
            if (!clockReady()) return;
            const corrected=exchangeNow(t), event=+p.E, age=corrected-event;
            if (!Number.isFinite(event)) return;
            if (g.kind==='trade') { s.observedLag=age; s.lagSeenLocal=t; }
            if (Math.abs(age)>freshness() || (g.kind==='trade' && (corrected-(+p.T)>freshness() || +p.T>corrected+freshness()))) {
                if(g.kind==='trade' && s.first!==null) { s.gaps++; reset(s); }
                if(g.kind==='book') {s.book=null;s.paper=null;s.pending=null;}
                // Reconnect only after sustained true event backlog, after independent clock calibration.
                if(age>10000) { if(!g.backlogAt) {g.backlogAt=t;g.backlogN=0;} g.backlogN=(g.backlogN||0)+1;
                    if(t-g.backlogAt>=5000&&g.backlogN>=20) {log('FLOWALL backlog '+g.kind+' age='+Math.round(age));disconnect(g);g.backlogAt=0;g.backlogN=0;}
                }
                return;
            }
            g.backlogAt=0;g.backlogN=0;g.fail=0;
            if (g.kind === 'trade') trade(s,p,corrected);
            else book(s,p,corrected);
        }
        catch { } });
        const fail = () => { if (g.ws === w)
            disconnect(g); };
        w.addEventListener('close', fail);
        w.addEventListener('error', fail);
    }
    catch {
        disconnect(g);
    } }
    function reconcile(v, rows) {
        const wanted = new Map(rows.map(x => [v.prefix + x.symbol, x]));
        for (const [key, s] of states) {
            if (s.venue === v.id && !wanted.has(key))
                states.delete(key);
        }
        for (const [key, x] of wanted) {
            if (!states.has(key))
                states.set(key, state(v, x));
        }
        // Keep existing groups if their symbol set is unchanged; only rebuild the affected venue on catalog changes.
        const members = [...states.values()].filter(s => s.venue === v.id).sort((a, b) => a.raw.localeCompare(b.raw));
        const sig = members.map(s => s.raw).join('|');
        if (v.sig === sig)
            return;
        v.sig = sig;
        for (const [key, g] of groups) {
            if (g.venue === v) {
                disconnect(g, false);
                groups.delete(key);
            }
        }
        let stagger = 0;
        for (const kind of ['trade', 'book'])
            for (let i = 0; i < members.length; i += 40) {
                const g = { venue: v, kind, members: members.slice(i, i + 40), ws: null, next: clock() + stagger++ * 200, at: 0, fail: 0 };
                groups.set(v.id + kind + i, g);
            }
    }
    async function catalog() { if (loading || !active)
        return; loading = true; try {
        await Promise.all(venues.map(async (v) => { var _a; const c = new AbortController(), timeout = setTimeout(() => c.abort(), 10000); try {
            const r = await fetcher(v.rest, { signal: c.signal });
            if (!r.ok)
                throw Error('HTTP ' + r.status);
            const d = await r.json();
            if (!active)
                return;
            const rows = (_a = d.symbols) === null || _a === void 0 ? void 0 : _a.filter(x => (x.status || x.contractStatus) === 'TRADING' && x.contractType && x.contractType !== 'NONE' && typeof x.symbol === 'string' && x.symbol.length > 0 && x.symbol.length <= 80 && !/[/?#\s]/.test(x.symbol) && (v.id !== 'coin' || +x.contractSize > 0));
            if (!(rows === null || rows === void 0 ? void 0 : rows.length))
                throw Error('empty catalog');
            reconcile(v, rows);
            v.catalogAt = clock();
            v.error = '';
        }
        catch (e) {
            v.error = String(e.message || e);
            log('FLOWALL catalog ' + v.id + ' ' + v.error);
        }
        finally {
            clearTimeout(timeout);
        } }));
    }
    finally {
        loading = false;
        nextCatalog = clock() + (venues.some(v => v.error) ? 30000 : 300000);
    } }
    function closeMark(retry = true) { const w = markSocket; markSocket = null; markNext = retry ? clock() + Math.min(30000, 1000 * 2 ** Math.min(markFail++, 5)) : Infinity; try {
        w === null || w === void 0 ? void 0 : w.close();
    }
    catch { } }
    function connectMark(now) { try {
        const w = makeSocket('wss://fstream.binance.com/market/ws/!markPrice@arr@1s');
        markSocket = w;
        markAt = now;
        w.addEventListener('message', ev => { if (!active || markSocket !== w)
            return; try {
            const payload = JSON.parse(ev.data), rows = payload.data || payload;
            if (!Array.isArray(rows))
                return;
            const local=clock(); markAt=local; if(!clockReady()) return; const t=exchangeNow(local);
            markFail = 0;
            for (const x of rows) {
                const s = states.get(x.s), px = +x.p, at = +x.E;
                if (s && Number.isFinite(px) && px > 0 && Number.isFinite(at) && Math.abs(t - at) <= 4000 && at >= (s.markTime || 0)) {
                    s.mark = px;
                    s.markTime = at;
                }
            }
        }
        catch { } });
        const fail = () => { if (markSocket === w)
            closeMark(); };
        w.addEventListener('close', fail);
        w.addEventListener('error', fail);
    }
    catch {
        closeMark();
    } }
    async function refreshQuotes() {
        if (restBusy || !active || !states.size) return;
        restBusy = true; const gen = generation; let interval = 15000;
        const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 8000);
        try {
            const r = await fetcher('https://fapi.binance.com/fapi/v2/ticker/price', {signal:controller.signal});
            if (!r.ok) { if (r.status === 429 || r.status === 418) interval = 120000; throw Error('HTTP '+r.status); }
            const rows = await r.json(); if (!Array.isArray(rows)) throw Error('invalid ticker array');
            if (!active || gen !== generation) return;
            const t = exchangeNow(); let n = 0;
            for (const x of rows) { const p = +x.price, at = +x.time; if (states.has(x.symbol) && p > 0 && Number.isFinite(p) && at > 0 && at <= t + 2000) { quotes.set(x.symbol,{price:p,at}); n++; } }
            if (!n) throw Error('no matching ticker'); restAt = t; restError = '';
            for (const key of quotes.keys()) if (!states.has(key)) quotes.delete(key);
        } catch(e) { if (gen === generation) { restError = String(e.message || e).slice(0,100); interval = Math.max(interval,30000); } }
        finally { clearTimeout(timeout); restBusy = false; restNext = clock()+interval; }
    }
    function tick() { if (!active)
        return; const now = clock(); if(!syncBusy&&now>=syncNext) void calibrate(); if (now >= nextCatalog && !loading)
        void catalog(); if (markSocket && now - markAt > 10000)
        closeMark(); if (!markSocket && now >= markNext)
        connectMark(now); for (const g of groups.values()) {
        if (g.ws && now - g.at > 45000)
            disconnect(g);
        if (!g.ws && now >= g.next)
            connect(g, now);
    } if (now >= restNext && !restBusy && states.size) void refreshQuotes();
    if (!cache || now - computed >= 500) compute(now); }
    function compute(now) {
        var _a, _b;
        const started = performance.now(), localNow=now, timeOK=clockReady(), limit=freshness(); now=exchangeNow(localNow);
        const symbols = [];
        for (const s of states.values()) {
            const age = s.last === null ? null : now - s.last, bookAge = s.book ? now - s.book.at : null;
            const fresh = timeOK && s.tradeOnline && age !== null && age >= -limit && age <= limit && Math.abs(now - s.event) <= limit && now - s.received <= limit;
            const qfresh = timeOK && s.bookOnline && bookAge !== null && bookAge >= -limit && bookAge <= limit;
            const end = Math.floor(now / 1000) * 1000;
            let paper;
            const endChanged = ((_a = s.view) === null || _a === void 0 ? void 0 : _a.end) !== end; // evaluate once per second unless active, and invalidate immediately on stale feed
            if (!fresh || !qfresh || s.paper || endChanged || !s.view)
                paper = updatePaper(s, now, fresh && qfresh, end);
            else
                paper = s.view.paper;
            let windows = (_b = s.view) === null || _b === void 0 ? void 0 : _b.windows;
            if (endChanged || !windows) {
                windows = [5, 10, 30].map(seconds => { const begin = end - seconds * 1000; if (s.connectedAt === null || s.connectedAt > begin)
                    return { seconds, state: 'warming' }; const w = sum(s, begin, end); return { seconds, state: 'ready', buy: w.buy, sell: w.sell, count: w.n, buyShare: w.total ? w.buy / w.total : null }; });
            }
            s.view = { end, paper, windows };
            const warmed = windows[2].state === 'ready', markFresh = timeOK && s.markTime !== null && Math.abs(now - s.markTime) <= 4000, connected = !!s.tradeOnline && s.connectedAt !== null, delayed = s.event !== null && s.received !== null && s.received - s.event > 2000;
            const observed = timeOK && connected && s.first!==null && !delayed && !(s.lagSeenLocal!==null&&localNow-s.lagSeenLocal<5000&&Math.abs(s.observedLag)>limit);
            const backup = quotes.get(s.symbol);
            symbols.push({ restPrice: backup ? backup.price : null, restPriceAt: backup ? backup.at : null, symbol: s.symbol, price: fresh ? s.price : null, mid: qfresh ? (s.book.bid + s.book.ask) / 2 : null, mark: markFresh ? s.mark : null, markAt: markFresh ? s.markTime : null, priceAt: fresh ? s.last : qfresh ? s.book.at : null, quoteUnit: s.unit, paper: fresh && qfresh ? paper : { state: 'waiting', reason: !timeOK ? '交易所校时未就绪' : !connected ? '成交流未连接' : delayed ? '成交传输延迟' : !fresh ? '暂无新成交 · 不生成计划' : '盘口待更新 · 不生成计划' }, listed: true, connected, fresh: !!fresh, bookFresh: !!qfresh, warmed, lastTradeAgeMs: age, tradeFlow: { state: observed ? 'live' : 'stale', ageMs: age, windows: observed ? windows : [] } });
        }
        const output = venues.map(v => { const xs = symbols.filter(x => states.get(x.symbol).venue === v.id), scanned = xs.filter(x => x.fresh).length, warmed = xs.filter(x => x.fresh && x.warmed).length; return { id: v.id, label: v.label, catalog: xs.length, scanned, warmed, online: scanned > 0, symbols: xs, error: v.error || null }; });
        const l = [...states.values()].filter(s => s.lagSeenLocal!==null && localNow-s.lagSeenLocal<=5000 && Number.isFinite(s.observedLag)).map(s=>s.observedLag).sort((a,b)=>a-b);
        computed = localNow;
        cache = { timeSync:{ready:timeOK,offsetMs:sync?Math.round(sync.offset):null,rttMs:sync?Math.round(sync.rtt):null,uncertaintyMs:sync?sync.uncertainty:null,error:syncError}, fallback: { at: restAt, error: restError, count: quotes.size }, serverAt: localNow, exchangeAt: now, intervalMs: 500, total: symbols.length, scanned: symbols.filter(s => s.fresh).length, warmed: symbols.filter(s => s.fresh && s.warmed).length, connectedCount: symbols.filter(s => s.connected).length, quoteCount: symbols.filter(s => s.price != null || s.mid != null || s.mark != null).length, activeCount: symbols.filter(x => { var _a; return ((_a = x.paper) === null || _a === void 0 ? void 0 : _a.state) === 'active'; }).length, signals: [], recent: [], venues: output, transport: { mode: 'WebSocket', eventLag: { n: l.length, avg: l.length ? l.reduce((a, b) => a + b, 0) / l.length : null, p95: l.length ? l[Math.ceil(l.length * .95) - 1] : null, max: l.length ? l[l.length - 1] : null }, processingMs: performance.now() - started, diagnostics: { gapCount: [...states.values()].reduce((n, s) => n + s.gaps, 0), channels: { market: { state: symbols.filter(s => s.fresh).length + '/' + symbols.length }, public: { state: symbols.filter(s => s.bookFresh).length + '/' + symbols.length } } } } };
        return cache;
    }
    function snapshot() { const now = clock(); return cache && now - computed < 750 ? cache : compute(now); }
    function start() { var _a; if (active)
        return; active = true; nextCatalog = 0; markNext = 0; tick(); timer = setInterval(tick, 250); (_a = timer.unref) === null || _a === void 0 ? void 0 : _a.call(timer); }
    function stop() { active = false; generation++; syncEpoch++; sync=null;syncBusy=false;syncNext=0; quotes.clear(); restAt=0; restError=""; restNext=0; clearInterval(timer); closeMark(false); for (const g of groups.values())
        disconnect(g, false); groups.clear(); states.clear(); for (const v of venues)
        v.sig = null; cache = null; computed = 0; }
    return { start, stop, tick, snapshot };
}
module.exports = { createExtremeScanner, plan, updatePaper };
