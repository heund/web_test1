class MunjeonFlow extends HTMLElement {
    connectedCallback() {
        const videos = [...this.querySelectorAll('video')];
        const phone = videos[0];
        const toggle = this.querySelector('[data-toggle]');
        const sites = [...this.querySelectorAll('[data-place]')];
        const name = this.querySelector('.mf-place b');
        const story = this.querySelector('.mf-place span');
        // Measure the actual screens so the path also follows the stacked mobile layout.
        const layout = this.querySelector('.mf-layout');
        const hub = this.querySelector('.mf-route svg');
        const island = this.querySelector('.mf-island video');
        const wire = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        wire.setAttribute('aria-hidden', 'true');
        wire.setAttribute('class', 'mf-wire');
        wire.innerHTML = '<path/><path class="mf-pulse"/>';
        layout.prepend(wire);
        this.geometry = new ResizeObserver(() => {
            const box = layout.getBoundingClientRect();
            if (!box.width) return;
            const a = phone.getBoundingClientRect();
            const b = hub.getBoundingClientRect();
            const c = island.getBoundingClientRect();
            const x = b.left + b.width / 2 - box.left;
            const y = b.top + b.height / 2 - box.top;
            const mobile = c.top > a.bottom;
            const endX = c.left - box.left + (mobile ? c.width / 2 : 0);
            const endY = c.top - box.top + (mobile ? 0 : c.height / 2);
            const mid = mobile ? box.width - 3 : (x + endX) / 2;
            const bend = mobile
                ? 'H ' + (mid - 9) + ' q 9 0 9 9 V ' + (endY - 20) + ' q 0 9 -9 9 H ' + endX + ' V ' + endY
                : 'C ' + mid + ' ' + y + ' ' + mid + ' ' + endY + ' ' + endX + ' ' + endY;
            for (const path of wire.children) path.setAttribute('d', 'M ' + (a.right - box.left) + ' ' + y + ' H ' + x + ' ' + bend);
        });
        this.geometry.observe(layout);
        this.geometry.observe(island);
        this.geometry.observe(hub);
        let enabled = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        let visible = false;
        let selected = -1;
        const highlight = index => {
            if (selected === index) return;
            selected = index;
            sites.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
            name.textContent = sites[index].dataset.place;
            story.textContent = sites[index].dataset.story;
        };
        const update = () => {
            const playing = enabled && visible;
            this.classList.toggle('mf-playing', playing);
            toggle.textContent = playing ? toggle.dataset.pause : toggle.dataset.play;
            videos.forEach(video => {
                video.controls = false;
                video.muted = true;
                if (playing) video.play().catch(error => {
                    if (error.name !== 'AbortError') video.controls = true;
                });
                else video.pause();
            });
        };
        // The presentation montage contains ten four-second recordings.
        phone.ontimeupdate = () => highlight(Math.min(sites.length - 1, Math.floor(phone.currentTime / 4)));
        // Static previews without byte ranges need a seekable local copy.
        let localSource;
        let requestedTime;
        sites.forEach((button, i) => {
            button.onclick = async () => {
                requestedTime = 4 * i + 0.05;
                if (!phone.seekable.length || phone.seekable.end(0) < requestedTime) {
                    localSource ??= fetch(phone.getAttribute('src')).then(response => {
                        if (!response.ok) throw new Error('Unable to load the app recording');
                        return response.blob();
                    }).then(blob => {
                        if (!this.isConnected) return;
                        this.localURL = URL.createObjectURL(blob);
                        phone.src = this.localURL;
                        phone.load();
                        update();
                    });
                    try { await localSource; }
                    catch { localSource = null; phone.controls = true; return; }
                }
                if (!this.isConnected || requestedTime !== 4 * i + 0.05) return;
                phone.currentTime = requestedTime;
                highlight(i);
            };
        });
        toggle.onclick = () => { enabled = !enabled; update(); };
        this.observer = new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            update();
        });
        this.observer.observe(this);
    }
    disconnectedCallback() {
        this.geometry?.disconnect();
        this.querySelector('.mf-wire')?.remove();
        this.observer?.disconnect();
        if (this.localURL) URL.revokeObjectURL(this.localURL);
        this.querySelectorAll('video').forEach(video => video.pause());
    }
}
customElements.define('munjeon-flow', MunjeonFlow);

class MunjeonMap extends HTMLElement {
    connectedCallback() {
        const atlas = this.querySelector('.mj-atlas');
        const setArea = area => {
            atlas.dataset.area = area;
            atlas.querySelectorAll('button[data-area]').forEach(control => {
                control.setAttribute('aria-pressed', String(control.dataset.area === area));
            });
            atlas.querySelectorAll('[data-qr]').forEach(pin => {
                pin.inert = area === 'town' && Number(pin.dataset.qr) > 12;
            });
        };
        const select = id => {
            const entry = this.querySelector('.mj-key [data-qr="' + id + '"]');
            this.querySelectorAll('[data-qr]').forEach(item => {
                item.setAttribute('aria-pressed', String(item.dataset.qr === id));
            });
            this.querySelector('.mj-current').hidden = false;
            this.querySelector('.mj-current small').textContent = 'QR ' + id.padStart(2, '0') + ' \u00b7 ' + entry.dataset.kind;
            this.querySelector('.mj-current strong').textContent = entry.lastElementChild.textContent;
            this.querySelector('.mj-current span').textContent = entry.dataset.story;
        };
        this.onclick = event => {
            const button = event.target.closest('button');
            if (!button) return;
            if (button.dataset.area) {
                setArea(button.dataset.area);
                if (this.querySelector('[inert][aria-pressed="true"]')) {
                    this.querySelectorAll('[data-qr]').forEach(item => item.setAttribute('aria-pressed', 'false'));
                    this.querySelector('.mj-current').hidden = true;
                }
                return;
            }
            const id = button.dataset.qr;
            if (!id) return;
            setArea(Number(id) <= 12 ? 'town' : 'all');
            select(id);
            if (button.closest('.mj-key')) atlas.scrollIntoView({ block: 'nearest' });
        };
    }
}
customElements.define('munjeon-map', MunjeonMap);

// One long page: the dots show the current section and scroll to it.
class MunjeonPages extends HTMLElement {
    connectedCallback() {
        const pages = [...this.querySelectorAll('.mj-page')];
        // On mobile some texts sit above their section's title, so aim for the title itself.
        const starts = pages.map(page => page.querySelector('.mj-placements > header, munjeon-flow') || page);
        const dots = [...this.querySelectorAll('.desktop-resonance-dot')];
        const mark = index => dots.forEach((dot, i) => {
            dot.classList.toggle('active', i === index);
            dot.setAttribute('aria-pressed', String(i === index));
        });
        // Keep the chosen dot while its own smooth scroll is still running.
        let lockedUntil = 0;
        dots.forEach((dot, index) => {
            dot.onclick = () => {
                lockedUntil = Date.now() + 400;
                mark(index);
                starts[index].scrollIntoView({ behavior: 'smooth', block: 'start' });
            };
        });
        // YouTube loads only once the artist's own thumbnail is clicked.
        const talk = this.querySelector('.mj-talk-play');
        if (talk) talk.onclick = event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey) return;
            event.preventDefault();
            const player = document.createElement('iframe');
            player.src = talk.dataset.embed;
            player.title = talk.dataset.title;
            player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
            player.allowFullscreen = true;
            player.referrerPolicy = 'strict-origin-when-cross-origin';
            talk.replaceWith(player);
            player.focus();
        };
        this.onscrollspy = () => {
            if (!this.offsetHeight) return;
            if (Date.now() < lockedUntil) {
                lockedUntil = Date.now() + 150;
                return;
            }
            const view = this.closest('.content-body, .mobile-content-container')?.getBoundingClientRect();
            const top = Math.max(0, view?.top ?? 0);
            const bottom = Math.min(innerHeight, view?.bottom ?? innerHeight);
            const line = top + (bottom - top) * 0.3;
            let current = 0;
            starts.forEach((start, i) => { if (start.getBoundingClientRect().top <= line) current = i; });
            if (this.getBoundingClientRect().bottom <= bottom + 2) current = pages.length - 1;
            mark(current);
        };
        // Capture, because desktop and mobile scroll different containers.
        document.addEventListener('scroll', this.onscrollspy, { capture: true, passive: true });
    }
    disconnectedCallback() {
        document.removeEventListener('scroll', this.onscrollspy, { capture: true });
    }
}
customElements.define('munjeon-pages', MunjeonPages);
