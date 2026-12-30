// 画面が広いとき、表紙から裏表紙までを1冊の本として見せ、めくって読めるようにする。
// 狭い画面、印刷、JavaScriptが動かない環境では、縦に長い1枚のページのまま読める。
(() => {
    const P = 740, H = 1051, M = 50, GAP = M * 2; // 1ページの幅と高さ(A5判の比率)、左右の余白。全体を拡大、縮小して画面に合わせるので、割り付けは画面によらず同じになる
    const root = document.documentElement, first = window.BOOK_PAGES || {};
    const homeMain = document.querySelector('.content main'), wait = () => root.classList.remove('sp-wait');
    const fileName = path => { const n = (path.split('/').pop() || 'index.html').replace(/\.html$/, ''); return n === 'index' ? 'cover' : n; };
    const startName = fileName(location.pathname);
    const $ = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.append(e); return e; };
    const store = (k, v) => { try { return v === undefined ? sessionStorage.getItem(k) : v === null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, v); } catch { return null; } };

    // 本の外へのリンクは、新しいタブで開く。後から読み込む章のリンクにも効くように、押されたときに決める
    document.addEventListener('click', e => { const a = e.target.closest?.('a[href]'); if (a && /^https?:$/.test(a.protocol) && a.host !== location.host) { a.target = '_blank'; a.rel = 'noopener'; } }, true);

    // 左上のボタンで、目次を画面の左に出したり、しまったりする
    const toggle = document.getElementById('mdbook-sidebar-toggle'), box = document.getElementById('mdbook-sidebar-toggle-anchor');
    if (box) box.checked = false;
    root.classList.remove('sidebar-visible');
    const side = $('nav', 'sp-side'), SIDE = 320, roomy = matchMedia('(min-width: 1000px)'); let sideOpen = false, slide = () => { };
    side.id = 'sp-side'; side.setAttribute('aria-label', '目次');
    const rows = (window.BOOK_HEADS || []).map(([n, t, sub, href]) => {
        const a = $('a', sub ? 'sub' : '', side); a.href = href; $('span', '', a).textContent = t; $('i', '', a).textContent = n; return a;
    });
    const mark = a => { rows.forEach(r => r === a ? r.setAttribute('aria-current', 'true') : r.removeAttribute('aria-current')); if (a && sideOpen) side.scrollTop = a.offsetTop - side.clientHeight / 3; };
    if (toggle && rows.length) {
        const b = $('button', 'icon-button'); b.type = 'button'; b.title = '目次'; b.setAttribute('aria-label', '目次'); b.setAttribute('aria-controls', side.id);
        b.append(...toggle.childNodes); toggle.replaceWith(b); document.body.append(side);
        const set = yes => { sideOpen = yes; side.inert = !yes; b.setAttribute('aria-expanded', yes); root.classList.toggle('sp-side-open', yes); store('sp-side', yes ? 1 : null); mark(rows.find(r => r.hasAttribute('aria-current'))); slide(); };
        b.onclick = () => set(!sideOpen); set(roomy.matches && !!store('sp-side'));
        mark(rows.find(r => r.getAttribute('href') === startName + '.html'));
    }
    if (!homeMain || startName === 'print' || startName === '404') return wait();

    const isFile = location.protocol === 'file:';
    const reloaded = ['reload', 'back_forward'].includes(performance.getEntriesByType('navigation')[0]?.type) || !!store('sp-again');
    store('sp-again', null);
    if (isFile) { // ファイルを直接開いたときは、アドレスを書き換えられない。読み直しても続きから読めるようにする
        const at = store('sp-at');
        if (reloaded && at && at !== startName) { store('sp-at', null); store('sp-again', 1); location.replace(at + '.html'); return; }
        store('sp-at', null);
    }

    const calm = matchMedia('(prefers-reduced-motion: reduce)'), wide = matchMedia('(min-width: 1000px) and (min-height: 520px)');
    let scrollMode = false; try { scrollMode = localStorage.getItem('book-scroll') === '1'; } catch { }
    let on = false, stage, book, base, face, nums, prevButton, nextButton, scale = 1, flip = null, part = null, cur = 0, job = 0, guide = null;
    const parts = new Map(), home = homeMain.parentElement, anchor = homeMain.nextSibling;

    // ---- 章を読み込み、割り付ける ----
    const describe = (name, doc, main) => {
        const go = rel => { const a = doc.querySelector(`.nav-chapters.${rel}`); return a ? fileName(a.getAttribute('href')) : null; };
        const c = main.querySelector('a.cover');
        return { name, main, title: doc.title.split(' - ')[0], fullTitle: doc.title, prev: go('previous'), next: go('next'), kind: c ? (c.classList.contains('back') ? 'back' : 'cover') : 'text', total: 2 };
    };
    const source = name => isFile
        ? new Promise((ok, ng) => { // ファイルを直接開いたときはfetchを使えないので、見えない枠で開き、中身を送ってもらう(中身を送るコードはtheme/head.hbsにある)
            const f = $('iframe'); f.name = 'sp-part'; f.hidden = true; f.src = name + '.html';
            const done = (then, v) => { removeEventListener('message', hear); clearTimeout(late); f.remove(); then(v); };
            const hear = e => { if (e.source === f.contentWindow && typeof e.data?.part === 'string') done(ok, e.data.part); };
            const late = setTimeout(() => done(ng), 8000); addEventListener('message', hear); document.body.append(f);
        })
        : fetch(name + '.html').then(r => r.ok ? r.text() : Promise.reject(r.status));
    const split = main => main.querySelectorAll('pre').forEach(e => { if (e.textContent.trim().split('\n').length > 12) e.classList.add('long'); }); // 長いコードは、ページをまたいでよい
    const buttons = main => { // コードの右上の、コピーのボタン。最初に開いた章は、mdBookが付けた英語のボタンと取り替える
        main.querySelectorAll('pre > .buttons').forEach(e => e.remove());
        const button = (parent, cls, title, html) => { const b = $('button', cls, parent); b.title = title; b.setAttribute('aria-label', title); b.innerHTML = html; return b; };
        main.querySelectorAll('pre > code').forEach(c => {
            const pre = c.parentElement, bar = $('div', 'buttons'); pre.prepend(bar);
            const copy = button(bar, 'clip-button', 'コピーする', '<i class="tooltiptext"></i>');
            copy.onmouseout = () => { copy.firstChild.innerText = ''; copy.className = 'clip-button'; };
        });
    };
    const dress = main => { // mdBookが、開いたページのコードに付ける色を、後から読み込んだ章にも付ける
        main.querySelectorAll('code').forEach(c => { if (!c.parentElement.classList.contains('header')) { window.hljs?.highlightBlock(c); c.classList.add('hljs'); } });
        split(main); buttons(main);
    };
    buttons(homeMain);
    const spreads = p => Math.ceil(p.total / 2);
    const zoomed = p => p.strip.getBoundingClientRect().width / p.strip.offsetWidth || scale; // いま画面に出ている倍率。動いている途中でも正しく測れるようにする
    const pageOf = (p, el) => { const r = el.getClientRects()[0]; return r ? Math.max(0, Math.floor((r.left - p.strip.getBoundingClientRect().left) / zoomed(p) / P + 0.01)) : 0; };
    const NIGHT = '.opening, .dawn, .door, h1:has(+ .opening), h1:has(+ .door), h2:has(+ .opening)'; // 夜の物語にあたる所
    const measure = p => { p.strip.style.width = '';
        const count = () => Math.max(1, Math.round((p.main.scrollWidth + GAP) / P)), town = p.main.querySelector(':scope > .town:last-child');
        town?.classList.remove('alone'); p.main.classList.remove('tight');
        const tail = p.main.querySelector(':scope > h2:has(+ .opening):not(h1 + *)')?.previousElementSibling; // 解説の最後
        const end = () => { const r = [...tail.getClientRects()].pop(), o = p.main.getBoundingClientRect(); return [Math.floor((r.left - o.left) / zoomed(p) / P + 0.01), (r.bottom - o.top) / o.height]; };
        if (tail) { const [n, fill] = end(); if (fill < 0.3) { p.main.classList.add('tight'); if (end()[0] >= n) p.main.classList.remove('tight'); } } // 数行だけこぼれるときは、章の行間を少し詰める
        p.total = count();
        if (town && p.total % 2) { town.classList.add('alone'); p.total = count(); } // 右のページが余るときは、街の夜景を1ページ使って見せる
        p.strip.style.width = spreads(p) * 2 * P + 'px';
        const x0 = p.strip.getBoundingClientRect().left, z = zoomed(p), at = r => Math.floor((r.left - x0) / z / P + 0.01);
        p.night = new Set([...p.main.children].filter(e => e.matches(NIGHT)).flatMap(e => [...e.getClientRects()].map(at)));
        p.heads = [...p.main.querySelectorAll('h2')].map(h => [pageOf(p, h), h.textContent]);
    };
    const section = (p, i) => (p.heads.find(h => h[0] === i) || p.heads.findLast(h => h[0] < i) || [])[1] || ''; // i番目のページにある節の題
    const enable = (p, yes) => { // 見えていない章は、番号(id)を外しておく。ほかの章と重なるため
        p.view.classList.toggle('now', yes); p.view.inert = !yes;
        for (const [id, el] of p.ids) if (yes) el.id = id; else el.removeAttribute('id');
    };
    const loaded = el => Promise.all([...el.querySelectorAll('img')].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; })));
    const prepare = async p => {
        if (p.kind !== 'text') { p.img = p.main.querySelector('img'); if (!p.img.isConnected) p.img = Object.assign(new Image(), { src: p.img.getAttribute('src'), alt: p.img.alt }); await p.img.decode().catch(() => { }); return p; }
        p.view = $('div', 'sp-view', base); p.strip = $('div', 'sp-strip', p.view); p.strip.append(p.main);
        p.ids = new Map([...p.main.querySelectorAll('[id]')].map(e => [e.id, e])); enable(p, false);
        await Promise.all([loaded(p.main), document.fonts.ready]);
        measure(p);
        p.view.addEventListener('scroll', () => { // ページ内検索などで動かされたとき、見開きの位置にそろえる
            if (p !== part || !on) return;
            if (p.view.scrollTop) p.view.scrollTop = 0;
            if (Math.abs(p.view.scrollLeft - cur * 2 * P) > 1) show(p, Math.round(p.view.scrollLeft / (2 * P)));
        });
        p.main.addEventListener('toggle', e => { if (on && p === part) { measure(p); show(p, Math.floor(pageOf(p, e.target) / 2)); } }, true);
        p.main.addEventListener('focusin', e => { if (on && p === part && !flip) { const s = Math.floor(pageOf(p, e.target) / 2); if (s !== cur) show(p, s); } });
        return p;
    };
    const get = name => {
        if (!parts.has(name)) {
            const p = source(name).then(text => { const doc = new DOMParser().parseFromString(text, 'text/html'), main = document.adoptNode(doc.querySelector('.content main')); dress(main); return prepare(describe(name, doc, main)); });
            p.catch(() => parts.delete(name)); parts.set(name, p);
        }
        return parts.get(name);
    };

    // ---- 見せる ----
    const furnish = (p, page, i) => { // 柱(ページの上の題)とページ番号。何もないページには付けない
        if (!i || i >= p.total) return; // 章の始まりは右のページで、その左(0番目)は白いページ
        const side = (i % 2 ? 'r' : 'l') + (p.night.has(i) ? ' night' : '');
        $('div', `sp-head ${side}`, page).textContent = i % 2 ? section(p, i) : p.title;
        if (p.name in first) $('div', `sp-num ${side}`, page).textContent = first[p.name] + i;
    };
    const shift = p => ({ cover: -P / 2, back: P / 2 })[p.kind] || 0; // 閉じた本は、画面の真ん中に置く
    const missing = p => ({ l: p.kind === 'cover', r: p.kind === 'back' }); // 閉じた本には、片側しかない
    const clip = (l, r) => { base.classList.toggle('no-l', !!l); prevButton.style.visibility = l ? 'hidden' : ''; nextButton.style.visibility = r ? 'hidden' : ''; base.classList.toggle('no-r', !!r); };
    const page = (p, i, side) => { // i番目のページの写し。閉じた本の、ない側はnull
        if (missing(p)[i % 2 ? 'r' : 'l']) return null;
        const e = $('div', 'sp-page ' + side);
        if (p.kind !== 'text') { e.classList.add('face'); e.append(p.img.cloneNode()); return e; }
        e.classList.toggle('night', p.night.has(i));
        if (i < p.total) {
            const s = $('div', 'sp-strip', $('div', 'sp-window', e)); s.style.width = p.strip.style.width; s.style.transform = `translateX(${-i * P}px)`;
            const c = p.main.cloneNode(true); c.querySelectorAll('[id]').forEach(x => x.removeAttribute('id')); s.append(c);
        }
        furnish(p, e, i);
        return e;
    };
    const place = x => { book.style.translate = `${x * scale}px 0`; };
    const show = (p, s) => {
        if (part && part !== p && part.view) enable(part, false);
        part = p; cur = Math.min(Math.max(s, 0), spreads(p) - 1);
        nums.replaceChildren(); face.replaceChildren();
        if (p.kind === 'text') { enable(p, true); p.view.scrollLeft = cur * 2 * P; p.view.scrollTop = 0; furnish(p, nums, cur * 2); furnish(p, nums, cur * 2 + 1); }
        else face.append(p.img.cloneNode());
        book.dataset.kind = p.kind;
        [...base.querySelectorAll('.sp-half')].forEach((h, i) => h.classList.toggle('night', p.kind === 'text' && p.night.has(cur * 2 + i)));
        [prevButton, nextButton].forEach((b, i) => b.classList.toggle('night', p.kind === 'text' && p.night.has(cur * 2 + i)));
        guide?.(p);
        const m = missing(p); clip(m.l, m.r); place(shift(p));
        prevButton.hidden = !cur && !p.prev; nextButton.hidden = cur === spreads(p) - 1 && !p.next;
        document.title = p.fullTitle; if (swap) swap.hidden = p.kind !== 'text';
        store('sp:' + p.name, cur);
    };
    const near = () => setTimeout(() => { if (on) for (const n of [part.next, part.prev]) if (n) get(n).catch(() => { }); }, 150); // 隣の章を、先に読み込んでおく
    const turn = (p, s) => { // いまの見開きから、章pのs番目の見開きへめくる
        flip?.end();
        const order = q => ({ cover: -1, back: Infinity })[q.kind] ?? first[q.name] ?? 0;
        const from = part, a = cur * 2, next = p === from ? s > cur : order(p) > order(from), b = s * 2;
        if (p === from && s === cur) return;
        if (calm.matches) { show(p, s); return near(); }
        const layer = $('div', 'sp-flip'); layer.inert = true;
        const stay = next ? page(from, a, 'at-l') : page(from, a + 1, 'at-r'); if (stay) layer.append(stay);
        const leaf = $('div', 'sp-leaf ' + (next ? 'next' : 'prev'), layer);
        leaf.append(page(from, next ? a + 1 : a, 'front'), page(p, next ? b : b + 1, 'back'));
        show(p, s); book.append(layer);
        const m = missing(p); clip(m.l || (next && !stay), m.r || (!next && !stay));
        const hard = from.kind !== 'text' || p.kind !== 'text', time = { duration: hard ? 1300 : 700, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' };
        const moves = [leaf.animate([{ transform: 'rotateY(0)' }, { transform: `rotateY(${next ? -180 : 180}deg)` }], time)];
        for (const e of leaf.children) moves.push($('div', 'sp-shade', e).animate([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], time));
        if (shift(from) !== shift(p)) moves.push(book.animate([{ translate: `${shift(from) * scale}px 0` }, { translate: `${shift(p) * scale}px 0` }], time));
        const me = flip = { end() { if (flip !== me) return; flip = null; moves.forEach(x => x.cancel()); layer.remove(); const k = missing(part); clip(k.l, k.r); near(); } };
        moves[0].onfinish = me.end;
    };
    const address = (name, hash, s, how = 'pushState') => { // めくるたびに記録し、ブラウザの「戻る」でも1見開きずつ戻れるようにする
        if (isFile) { history[how]({ name, s }, ''); store('sp-at', name); } else history[how]({ name, s }, '', name + '.html' + hash);
    };
    const open = async (name, { hash = '', end = false, at = null, push = true } = {}) => {
        const mine = ++job;
        let p; try { p = await (part.name === name ? part : get(name)); } catch { if (mine === job) { store('sp-go', JSON.stringify({ name, end, at })); location.href = name + '.html' + hash; } return; } // 読み込めないときは画面ごと開く。開く見開きは引き継ぐ
        if (mine !== job || !on) return;
        const el = hash && p.ids?.get(decodeURIComponent(hash.slice(1)));
        const s = el ? Math.floor(pageOf(p, el) / 2) : end ? spreads(p) - 1 : at ?? 0;
        const to = Math.min(s, spreads(p) - 1);
        if (push && (p !== part || to !== cur || hash)) address(name, hash, to);
        turn(p, to);
    };
    const step = d => {
        const s = cur + d;
        if (s >= 0 && s < spreads(part)) { job++; address(part.name, '', s); turn(part, s); }
        else { const n = d > 0 ? part.next : part.prev; if (n) open(n, { end: d < 0 }); }
    };
    const fit = () => { if (!on) return; const x = sideOpen ? SIDE : 0; scale = Math.min((innerWidth - x - 64) / (2 * P + 12), (innerHeight - 122) / H); /* 本のまわりに、机の余白を残す */ book.style.left = `calc(50% + ${x / 2}px)`; book.style.transform = `translate(-50%, -50%) scale(${scale})`; if (part) place(shift(part)); };

    let slid = 0; slide = () => { if (!on) return; flip?.end(); book.classList.add('slide'); fit(); clearTimeout(slid); slid = setTimeout(() => book.classList.remove('slide'), 350); }; // 目次を出し入れするとき、本を横へ寄せる

    // ---- 組み立てと片づけ ----
    const build = () => {
        stage = $('div', 'sp-stage'); for (const [k, v] of [['w', P], ['h', H], ['m', M], ['t', H - 110]]) stage.style.setProperty('--' + k, v + 'px'); book = $('div', 'sp-book', stage); base = $('div', 'sp-base', book);
        $('div', 'sp-half l', base); $('div', 'sp-half r', base); face = $('div', 'sp-face', base); nums = $('div', 'sp-nums', base);
        [prevButton, nextButton] = [['prev', '前のページ', -1], ['next', '次のページ', 1]].map(([cls, label, d]) => { const b = $('button', 'sp-turn ' + cls, book); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.onclick = () => step(d); return b; });
        face.onclick = () => part.kind === 'cover' ? step(1) : open('cover');
        let last = 0, x0 = null; // 指や輪で送ったとき、1回の動きで1枚だけめくる
        stage.addEventListener('wheel', e => { if (e.ctrlKey) return; e.preventDefault(); const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, gap = e.timeStamp - last; last = e.timeStamp; if (gap > 160 && Math.abs(d) > 1) step(d > 0 ? 1 : -1); }, { passive: false });
        stage.addEventListener('touchstart', e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
        stage.addEventListener('touchend', e => { if (x0 === null) return; const d = x0 - e.changedTouches[0].clientX; if (Math.abs(d) > 60) step(d > 0 ? 1 : -1); });
        stage.addEventListener('click', e => { if (e.target.matches('figure img, .dawn img')) { e.preventDefault(); const i = $('img'); i.src = e.target.src; i.alt = e.target.alt; zoom.replaceChildren(i); zoom.showModal(); } });
    };
    const blocks = main => [...main.querySelectorAll('h1, h2, h3, p, pre, figure, li, table')];
    const mount = async () => {
        on = true;
        const again = !!part, y = scrollY, seen = y > 80 ? blocks(homeMain).find(e => e.getBoundingClientRect().bottom > 76) : null, same = left && Math.abs(left.y - y) < 3 ? left.cur : null;
        root.classList.add('spread'); // 読んでいた所を調べてから、見開きの見た目に変える
        if (!stage) build();
        home.insertBefore(stage, anchor); fit();
        if (again) { if (part.strip) { part.strip.append(part.main); measure(part); } show(part, same ?? (seen ? Math.floor(pageOf(part, seen) / 2) : cur)); return near(); }
        const p = describe(startName, document, homeMain); parts.set(startName, Promise.resolve(p)); split(homeMain);
        const kept = +store('sp:' + p.name) || 0; // 前に開いていた見開き
        let goal = null; try { goal = JSON.parse(store('sp-go')); } catch { } store('sp-go', null);
        await prepare(p); fit(); show(p, 0);
        if (p.kind === 'text') root.dataset.pages = JSON.stringify({ total: p.total, heads: Object.fromEntries([...p.main.querySelectorAll('h1[id], h2[id]')].map(h => [h.id, pageOf(p, h)])) });
        const t = location.hash && p.ids?.get(decodeURIComponent(location.hash.slice(1)));
        if (t) show(p, Math.floor(pageOf(p, t) / 2)); else if (seen && p.kind === 'text') show(p, Math.floor(pageOf(p, seen) / 2)); else if (goal?.name === p.name) show(p, goal.end ? spreads(p) - 1 : goal.at ?? 0); else if (reloaded) show(p, kept);
        address(p.name, location.hash, cur, 'replaceState'); wait(); root.classList.add('ready'); near();
    };
    let left = null; // 縦に続く表示へ切り替えたときの、見開きと縦の位置
    const unmount = () => {
        flip?.end();
        const old = cur, here = part.kind === 'text' ? blocks(part.main).find(e => pageOf(part, e) >= old * 2) : null;
        undo.hidden = true; on = false; home.insertBefore(part.main, anchor); stage.remove(); root.classList.remove('spread');
        if (here && old) scrollTo(0, here.getBoundingClientRect().top + scrollY - 70);
        left = { cur: old, y: scrollY };
    };
    const sync = () => {
        const want = wide.matches && !scrollMode;
        if (want && !on) mount();
        else if (!want && on) {
            if (part.name === startName) unmount();
            else { store('sp-block', part.kind === 'text' && cur ? blocks(part.main).findIndex(e => pageOf(part, e) >= cur * 2) : null); location.href = part.name + '.html'; }
        }
        if (!want) wait();
        swap.hidden = !wide.matches || (on && part ? part.kind !== 'text' : !!homeMain.querySelector('.cover'));
        swap.textContent = scrollMode ? '見開きで読む' : 'スクロールで読む';
    };
    const swap = $('button', 'icon-button sp-mode'); swap.type = 'button';
    document.querySelector('.right-buttons')?.prepend(swap);
    swap.onclick = () => { scrollMode = !scrollMode; try { localStorage.setItem('book-scroll', scrollMode ? '1' : '0'); } catch { } sync(); };

    // ---- 好きな所へ飛ぶ。棒の1目盛りが、見開き1つにあたる(0は表紙、1は0-1ページ、最後は裏表紙) ----
    const names = Object.keys(first), heads = window.BOOK_HEADS || [], last = window.BOOK_TOTAL || 1, end = Math.floor(last / 2) + 2;
    const nav = $('div', 'sp-nav'), bar = $('div', 'sp-bar', nav), range = $('input', '', bar), tip = $('div', 'sp-tip', bar);
    const undo = $('button', 'icon-button sp-undo'); undo.type = 'button'; undo.hidden = true; let from = null; // 飛ぶ前にいた所
    const spot = () => part.kind === 'cover' ? 0 : part.kind === 'back' ? end : first[part.name] / 2 + cur + 1;
    const spotOf = n => Math.floor(n / 2) + 1, opens = v => heads.find(h => !h[2] && h[0] === v * 2 - 1); // ページ番号から目盛りへ。その見開きで始まる章
    const numberOf = v => opens(v) ? v * 2 - 1 : v * 2 - 2; // 目盛りからページ番号へ。左が白いページなら、右の番号にする
    const leap = (name, to) => { from = spot(); undo.textContent = from === 0 ? '表紙へ戻る' : from === end ? '裏表紙へ戻る' : `${numberOf(from)}ページへ戻る`; undo.hidden = false; open(name, to); };
    const jump = v => {
        if (v === spot()) return;
        if (v <= 0) return leap('cover');
        if (v >= end) return leap('back');
        const n = names.findLast(x => first[x] <= v * 2 - 2); leap(n, { at: v - 1 - first[n] / 2 });
    };
    const x = v => `calc(8px + (100% - 16px) * ${v / end})`; // つまみの幅(16px)のぶん、端を内側に寄せる
    const peek = v => { // その見開きに何があるか
        const h = heads.findLast(h => h[0] <= v * 2 - 1), c = heads.findLast(h => h[0] <= v * 2 - 1 && !h[2]);
        tip.textContent = v <= 0 ? '表紙' : v >= end ? '裏表紙' : `${c[1]}${h !== c ? ' / ' + h[1] : ''} (${numberOf(v)}ページ)`;
        tip.hidden = false; tip.style.left = x(v);
        const r = tip.getBoundingClientRect(), over = Math.max(0, r.right - innerWidth + 8) - Math.max(0, 8 - r.left); if (over) tip.style.left = `calc(${x(v)} - ${over}px)`;
    };
    Object.assign(range, { type: 'range', min: 0, max: end, value: 0 }); range.setAttribute('aria-label', '本の中の位置'); tip.hidden = true;
    range.oninput = () => peek(+range.value); range.onchange = () => { tip.hidden = true; const v = +range.value; range.blur(); jump(v); };
    range.onpointermove = e => { const r = range.getBoundingClientRect(); peek(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left - 8) / (r.width - 16))) * end)); };
    range.onpointerleave = () => { tip.hidden = true; };
    const marks = heads.filter(h => !h[2]).flatMap(([n, t]) => { // 章の始まりの目印
        const s = t.match(/^第(\d+)章/)?.[1], label = s || (t === '付録' && t); if (!label) return [];
        const b = $('button', '', bar); b.type = 'button'; b.textContent = label; if (s) $('span', '', b).textContent = '章'; b.style.left = x(spotOf(n)); b.setAttribute('aria-label', t);
        b.onclick = () => { tip.hidden = true; b.blur(); jump(spotOf(n)); }; b.onpointerenter = () => peek(spotOf(n)); b.onpointerleave = () => { tip.hidden = true; };
        return [[n, b]];
    });
    const goto = $('form', 'sp-go', nav), box2 = $('input', '', goto); goto.append(`/ ${last}ページ`);
    Object.assign(box2, { type: 'text', inputMode: 'numeric' }); box2.setAttribute('aria-label', '開くページの番号'); box2.onfocus = () => box2.select();
    goto.onsubmit = e => { e.preventDefault(); const n = parseInt(box2.value.normalize('NFKC'), 10); box2.blur(); if (n) jump(spotOf(Math.min(Math.max(n, 1), last))); else guide(part); };
    document.querySelector('.menu-title')?.after(nav); nav.append(undo); undo.onclick = () => jump(from);
    guide = p => { const v = spot(), text = p.kind === 'text'; range.value = v; box2.value = text ? numberOf(v) : ''; mark(text ? rows[heads.findLastIndex(h => h[0] <= v * 2 - 1)] : null); const now = marks.findLast(m => m[0] <= v * 2 - 1 && text); marks.forEach(m => m[1].classList.toggle('now', m === now)); };
    const zoom = $('dialog', 'sp-zoom', document.body); zoom.onclick = () => zoom.close(); // 図は、押すと大きく見られる

    addEventListener('resize', fit);
    wide.addEventListener('change', sync);
    let printing = false;
    addEventListener('beforeprint', () => { if (on) { printing = true; unmount(); } });
    addEventListener('afterprint', () => { if (printing) { printing = false; mount(); } });
    addEventListener('popstate', e => { if (!on) return; const t = e.state; if (t?.name) open(t.name, { at: t.s, push: false }); else if (!isFile || location.hash) open(isFile ? part.name : fileName(location.pathname), { hash: location.hash, push: false }); });
    document.addEventListener('click', e => { // 本の中へのリンクは、開き直さずにめくる
        const a = e.target.closest?.('a[href]');
        if (!on || !a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target) return;
        const raw = a.getAttribute('href'), m = raw.match(/^([a-z0-9]+)\.html(#.*)?$/) || raw.match(/^()(#.+)$/);
        if (!m || (m[1] && !(m[1] in first) && !['cover', 'back'].includes(m[1]))) return;
        e.preventDefault(); leap(m[1] || part.name, { hash: m[2] || '' });
    });
    addEventListener('keydown', e => {
        if (!on || !part || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const d = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key] || (e.key === ' ' && !/^(BUTTON|SUMMARY|A)$/.test(e.target.tagName) ? (e.shiftKey ? -1 : 1) : 0);
        if (d) { e.preventDefault(); e.stopPropagation(); step(d); }
        else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const s = e.key === 'Home' ? 0 : spreads(part) - 1; if (s !== cur) { job++; address(part.name, '', s); turn(part, s); } }
    }, true);

    sync();
    const k = store('sp-block'); store('sp-block', null);
    if (!on && k !== null && k !== undefined) loaded(homeMain).then(() => { const e = blocks(homeMain)[+k]; if (e) scrollTo(0, e.getBoundingClientRect().top + scrollY - 70); });
})();
