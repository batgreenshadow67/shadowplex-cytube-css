(function () {
  const CHANNELS = [
    { name: "The-Kinoplex", label: "Robert's Kinoplex", emoji: "🍿" },
    { name: "Kinoplex-After-Dark", label: "Kinoplex After Dark", emoji: "🚬" },
    { name: "ParrotTV", label: "ParrotTV", emoji: "🦜" },
    { name: "The-Rats-Kinoplex", label: "The Rat's Kinoplex", emoji: "🐀" },
    { name: "DenOfKino", label: "Den of Kino", emoji: "🐴" },
    { name: "late-late-night-kino", label: "Late-Late Night Kino", emoji: "💡" },
    { name: "TheEigakan", label: "The Eigakan", emoji: "👺" },
    { name: "BestMovieChannel", label: "Elm Street Kinoplex", emoji: "🍕" },
    { name: "joostream", label: "The Kinoboy Lounge", emoji: "👮" },
    { name: "read_turkeyhandle", label: "/gmad/ Chads Theater", emoji: "🐉" },
    { name: "Taffers-Classic-Movies", label: "Taffer's Classic Movies", emoji: "🕵️" },
    { name: "Essexplex", label: "The Essexplex", emoji: "🚢" },
    { name: "starmanVHS", label: "Starman's VHS Cave", emoji: "📼" },
    { name: "the-greens-shadowplex", label: "The Green's Shadowplex", emoji: "🍏" },
    { name: "sakuranbo-shougakkou", label: "さくらんぼ小学校", emoji: "🎒" },
    { name: "Eggplex", label: "The Eggplex", emoji: "🥚" },
    { name: "DiggersDelving", label: "DiggersDelving", emoji: "🕳️" },
    { name: "foidplex", label: "The Foidplex", emoji: "🚺" },
    { name: "The-Brickhouse", label: "The Brickhouse", emoji: "🧱" },
    { name: "Ridgit", label: "The Smileplex", emoji: "😁" },
    { name: "thornsdrivein", label: "Thorn's Drive-In", emoji: "🚗" },
    { name: "theplexwithnoname", label: "The Plex With No Name", emoji: "🏜️" },
    { name: "Holyplex", label: "The Holyplex", emoji: "✝️" },
    { name: "AusPlex", label: "The Ausplex", emoji: "🇦🇺" },
    { name: "bearplex", label: "Bearplex", emoji: "👽" }
  ];

  const CHANNEL_TIMEOUT_MS = 7000;
  const MAX_CONCURRENT = 1;
  const DELAY_BETWEEN_MS = 1500;
  const RATE_LIMIT_BACKOFF_MS = 4000;
  const AUTO_UPDATE_MS = 3 * 60 * 1000; // Check every 3 minutes

  const SERVER_CACHE_KEY = "cytube_multiplex_socketconfigs_v1";
  const SERVER_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

  const MEDIA_CACHE_KEY = "cytube_multiplex_media_v1";
  const MEDIA_CACHE_TTL_MS = 30 * 1000; // 30 seconds (change to 0 to disable caching)

  function loadCache(key, ttl) {
    if (ttl <= 0) return {};
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (Date.now() - (parsed.ts || 0) > ttl) return {};
      return parsed.data || {};
    } catch (e) {
      return {};
    }
  }

  function saveCache(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
    } catch (e) {}
  }

  const serverCache = loadCache(SERVER_CACHE_KEY, SERVER_CACHE_TTL_MS);
  const mediaCache = loadCache(MEDIA_CACHE_KEY, MEDIA_CACHE_TTL_MS);

  function getCurrentChannelName() {
    if (typeof CHANNEL !== "undefined" && CHANNEL && CHANNEL.name) {
      return CHANNEL.name.toLowerCase();
    }
    const match = window.location.pathname.match(/^\/r\/([^\/]+)/i);
    return match ? decodeURIComponent(match[1]).toLowerCase() : "";
  }

  function getCurrentChannelMedia() {
    const titleEl = document.getElementById("currenttitle");
    const rawTitle = titleEl ? titleEl.textContent.trim() : "";
    const title = rawTitle && rawTitle !== "Nothing Playing" ? rawTitle : "Nothing playing";

    if (typeof PLAYER !== "undefined" && PLAYER && PLAYER.mediaId) {
      return {
        type: PLAYER.mediaType || "",
        id: PLAYER.mediaId,
        title: title
      };
    }

    const activeItem = document.querySelector("#queue .queue_active");
    if (activeItem && activeItem.dataset) {
      return {
        type: activeItem.dataset.type || "",
        id: activeItem.dataset.id || "",
        title: title
      };
    }

    return rawTitle ? { type: "", id: "", title: title } : null;
  }

  async function scrapeHomepage() {
    const results = {};
    try {
      const res = await fetch("/");
      if (!res.ok) return results;
      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, "text/html");

      const links = doc.querySelectorAll('a[href^="/r/"]');
      links.forEach((a) => {
        const href = a.getAttribute("href") || "";
        const match = href.match(/^\/r\/([^\/?#]+)/i);
        if (!match) return;
        const chName = decodeURIComponent(match[1]).toLowerCase();

        const row = a.closest("tr");
        if (!row) return;
        const cells = row.querySelectorAll("td");
        if (cells.length >= 3) {
          const title = cells[2].textContent.trim();
          if (title) {
            results[chName] = { type: "", id: "", title: title, fromHomepage: true };
          }
        }
      });
    } catch (e) {
      console.warn("[Multiplex] Homepage scrape failed:", e.message);
    }
    return results;
  }

  function getThumbnailInfo(media) {
    if (!media || (!media.id && !media.title)) {
      return { url: null, badge: "OFFLINE" };
    }

    if (media.loading) {
      return { url: null, badge: "LOADING..." };
    }

    if (media.fromHomepage && !media.id) {
      return { url: null, badge: "LIVE" };
    }

    const id = String(media.id || "").trim();
    const type = String(media.type || "").toLowerCase();

    if (type === "yt" || id.includes("youtube.com") || id.includes("youtu.be")) {
      const ytMatch = id.match(/(?:v=|youtu\.be\/|\/embed\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
      const ytId = ytMatch ? ytMatch[1] : id;
      return {
        url: ytId ? `https://img.youtube.com/vi/${ytId}/mqdefault.jpg` : null,
        badge: "YT"
      };
    }

    if (id.includes("archive.org")) {
      const match = id.match(/archive\.org\/(?:download|details|embed)\/([^\/]+)/i);
      if (match && match[1]) {
        return {
          url: `https://archive.org/services/img/${match[1]}`,
          badge: "ARCHIVE"
        };
      }
      return { url: null, badge: "ARCHIVE" };
    }

    if (id.includes("desu.si")) return { url: null, badge: "DESU.SI" };
    if (id.includes("8chan.tv") || id.includes("8chtv")) return { url: null, badge: "8CHAN.TV" };
    if (type === "dm") return { url: `https://www.dailymotion.com/thumbnail/video/${id}`, badge: "DM" };
    if (type === "vi") return { url: `https://vumbnail.com/${id}.jpg`, badge: "VIMEO" };

    return { url: null, badge: type ? type.toUpperCase() : "STREAM" };
  }

  function renderCard(ch, media) {
    const grid = document.getElementById("multiplex-grid");
    if (!grid) return;

    const cardId = `mp-card-${ch.name}`;
    const title = media && media.title ? media.title : "Nothing playing";
    const safeTitle = title.replace(/"/g, "&quot;");
    const thumb = getThumbnailInfo(media);

    const visualBlock = thumb.url
      ? `<img src="${thumb.url}" alt="${ch.label}" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';" style="width:100%; height:100%; object-fit:cover; display:block;">
         <div style="display:none; width:100%; height:100%; align-items:center; justify-content:center; flex-direction:column; color:#aaa; font-size:28px; background:#141619;">${ch.emoji}<span style="font-size:10px; margin-top:4px; letter-spacing:1px;">${thumb.badge}</span></div>`
      : `<div style="display:flex; width:100%; height:100%; align-items:center; justify-content:center; flex-direction:column; color:#aaa; font-size:28px; background:#141619;">${ch.emoji}<span style="font-size:10px; margin-top:4px; letter-spacing:1px; color:#5cb85c;">${thumb.badge}</span></div>`;

    const html = `
      <a id="${cardId}" href="/r/${ch.name}" target="_blank" style="text-decoration:none; color:#eee; width:195px; background:#1c1e22; border:1px solid #333; border-radius:6px; overflow:hidden; display:block; font-family:sans-serif;">
        <div style="position:relative; width:100%; aspect-ratio:16/9; background:#000;">
          ${visualBlock}
          <span style="position:absolute; top:5px; left:5px; background:rgba(0,0,0,0.8); color:#fff; font-size:10px; font-weight:bold; padding:2px 5px; border-radius:3px;">${ch.emoji} ${ch.label}</span>
          <span style="position:absolute; bottom:5px; right:5px; background:rgba(0,0,0,0.8); color:#5cb85c; font-size:9px; font-weight:bold; padding:1px 4px; border-radius:2px;">${thumb.badge}</span>
        </div>
        <div style="padding:6px 8px; font-size:11px; line-height:1.3;">
          <div style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;" title="${safeTitle}">${title}</div>
        </div>
      </a>
    `;

    const existing = document.getElementById(cardId);
    if (existing) {
      existing.outerHTML = html;
    } else {
      grid.insertAdjacentHTML("beforeend", html);
    }
  }

  // Pre-renders all cards in exact CHANNELS order so nothing jumps around
  function ensureFixedOrder() {
    const grid = document.getElementById("multiplex-grid");
    if (!grid) return;
    CHANNELS.forEach((ch) => {
      if (!document.getElementById(`mp-card-${ch.name}`)) {
        renderCard(ch, { title: "Loading...", loading: true });
      }
    });
  }

  async function getServerUrl(channelName, retryCount = 0) {
    if (serverCache[channelName]) return serverCache[channelName];

    const res = await fetch(`/socketconfig/${encodeURIComponent(channelName)}.json`);
    if ((res.status === 429 || res.status === 503) && retryCount < 2) {
      await new Promise((r) => setTimeout(r, 1500 * (retryCount + 1)));
      return getServerUrl(channelName, retryCount + 1);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const config = await res.json();
    const servers = config && config.servers ? config.servers : [];
    const server = servers.find((s) => s.secure) || servers[0];
    if (!server || !server.url) return null;

    serverCache[channelName] = server.url;
    saveCache(SERVER_CACHE_KEY, serverCache);
    return server.url;
  }

  function fetchChannelFresh(serverUrl, ch, attempt = 0) {
    return new Promise((resolve) => {
      if (typeof io === "undefined") {
        resolve(null);
        return;
      }

      const tempSocket = io(serverUrl, {
        forceNew: true,
        reconnection: false,
        transports: ["websocket", "polling"]
      });

      let done = false;
      let playlist = [];
      let currentUid = null;

      const finish = (media, reason, retryable = false) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { tempSocket.disconnect(); } catch (e) {}

        if (retryable && attempt < 1) {
          setTimeout(() => {
            fetchChannelFresh(serverUrl, ch, attempt + 1).then(resolve);
          }, RATE_LIMIT_BACKOFF_MS);
          return;
        }

        if (reason) console.warn(`[Multiplex] ${ch.name}:`, reason);
        resolve(media);
      };

      const checkPlaylistFallback = () => {
        if (!playlist.length || currentUid === null) return;
        const active = playlist.find((item) => String(item.uid) === String(currentUid));
        if (active && active.media) {
          finish(active.media);
        }
      };

      const timer = setTimeout(() => {
        finish(null, "timed out with no changeMedia or setCurrent", true);
      }, CHANNEL_TIMEOUT_MS);

      tempSocket.on("connect", () => {
        tempSocket.emit("joinChannel", { name: ch.name });
      });

      tempSocket.on("changeMedia", (media) => {
        if (media && (media.id || media.title)) {
          finish(media);
        }
      });

      tempSocket.on("playlist", (pl) => {
        if (Array.isArray(pl)) {
          playlist = pl;
          checkPlaylistFallback();
        }
      });

      tempSocket.on("setCurrent", (uid) => {
        currentUid = uid;
        checkPlaylistFallback();
      });

      tempSocket.on("errorMsg", (err) => finish(null, `errorMsg: ${JSON.stringify(err)}`));
      tempSocket.on("connect_error", (err) => {
        const isRateLimit = err && /rate limit/i.test(err.message || "");
        finish(null, `connect_error: ${err.message}`, isRateLimit);
      });
    });
  }

  let isRunning = false;

  async function runQueue(forceRefresh = false) {
    if (isRunning) return;
    const grid = document.getElementById("multiplex-grid");
    const status = document.getElementById("multiplex-status");
    if (!grid) return;

    isRunning = true;

    // 0. Lock all 25 slots in their exact CHANNELS order first
    ensureFixedOrder();

    const currentChName = getCurrentChannelName();
    const total = CHANNELS.length;
    let completed = 0;

    // 1. Render current channel immediately
    const currentCh = CHANNELS.find((ch) => ch.name.toLowerCase() === currentChName);
    if (currentCh) {
      const currentMedia = getCurrentChannelMedia();
      renderCard(currentCh, currentMedia);
      if (currentMedia) {
        mediaCache[currentCh.name] = currentMedia;
        saveCache(MEDIA_CACHE_KEY, mediaCache);
      }
      completed++;
    }

    const others = CHANNELS.filter((ch) => ch.name.toLowerCase() !== currentChName);

    // 2. Fast-pass: scrape the CyTube homepage for instant titles (1 request)
    if (status) status.textContent = "Checking CyTube homepage...";
    const homepageData = await scrapeHomepage();

    const toFetch = [];
    others.forEach((ch) => {
      const cached = !forceRefresh && mediaCache[ch.name];
      const home = homepageData[ch.name.toLowerCase()];

      const cacheIsStale =
        cached && home && home.title && cached.title &&
        cached.title.trim().toLowerCase() !== home.title.trim().toLowerCase();

      if (cached && !cacheIsStale) {
        renderCard(ch, cached);
        completed++;
      } else {
        if (home) {
          renderCard(ch, home);
        }
        toFetch.push(ch);
      }
    });

    if (toFetch.length === 0) {
      if (status) status.textContent = `Showing ${total} channels (cached)`;
      isRunning = false;
      return;
    }

    if (status) status.textContent = `Upgrading thumbnails ${completed} / ${total}...`;

    // 3. Slowly fetch exact thumbnails/types via Socket.io in the background
    let i = 0;
    async function worker() {
      while (i < toFetch.length) {
        const ch = toFetch[i++];
        let media = null;
        try {
          const url = await getServerUrl(ch.name);
          if (url) {
            media = await fetchChannelFresh(url, ch);
          }
        } catch (e) {
          console.warn(`[Multiplex] ${ch.name} socketconfig failed:`, e.message);
        }

        if (media) {
          renderCard(ch, media);
          mediaCache[ch.name] = media;
          saveCache(MEDIA_CACHE_KEY, mediaCache);
        } else if (!homepageData[ch.name.toLowerCase()]) {
          renderCard(ch, null);
        }

        completed++;
        if (status) status.textContent = `Upgrading thumbnails ${completed} / ${total}...`;
        if (i < toFetch.length) {
          await new Promise((r) => setTimeout(r, DELAY_BETWEEN_MS));
        }
      }
    }

    const workers = [];
    for (let w = 0; w < MAX_CONCURRENT; w++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    if (status) status.textContent = `Showing ${total} channels`;
    isRunning = false;
  }

  function init() {
    const btn = document.getElementById("multiplex-refresh");
    if (btn) btn.addEventListener("click", () => runQueue(true));

    const currentChName = getCurrentChannelName();
    const currentCh = CHANNELS.find((ch) => ch.name.toLowerCase() === currentChName);
    if (currentCh && typeof socket !== "undefined" && socket && socket.on) {
      socket.on("changeMedia", (media) => {
        renderCard(currentCh, media);
        mediaCache[currentCh.name] = media;
        saveCache(MEDIA_CACHE_KEY, mediaCache);
      });
    }

    // Initial load
    runQueue(false);

    // Auto-update loop (skips if the tab is in the background)
    setInterval(() => {
      if (!document.hidden && !isRunning) {
        runQueue(false);
      }
    }, AUTO_UPDATE_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
