(function () {
  const CHANNELS = [
    { name: "The-Kinoplex", label: "Robert's Kinoplex", emoji: "🎬" },
    { name: "Kinoplex-After-Dark", label: "Kinoplex After Dark", emoji: "🚬" },
    { name: "ParrotTV", label: "ParrotTv", emoji: "🦜" },
    { name: "The-Rats-Kinoplex", label: "The Rat's Kinoplex", emoji: "🐀" },
    { name: "DenOfKino", label: "Den Of Kino", emoji: "🐴" },
    { name: "late-late-night-kino", label: "Late-Late Night Kino", emoji: "💡" },
    { name: "TheEigakan", label: "The Eigakan", emoji: "👺" },
    { name: "BestMovieChannel", label: "Elm Street Kino", emoji: "🎬" },
    { name: "joostream", label: "The Kinoboy Lounge", emoji: "🎬" },
    { name: "read_turkeyhandle", label: "/gmad/ Chads Theater", emoji: "🐉" },
    { name: "Taffers-Classic-Movies", label: "Taffer's Classic Movies", emoji: "🕵️" },
    { name: "Essexplex", label: "The Essexplex", emoji: "🎬" },
    { name: "starmanVHS", label: "Starman's VHS Cave", emoji: "📼" },
    { name: "the-greens-shadowplex", label: "The Green's Shadowplex", emoji: "🍏" },
    { name: "sakuranbo-shougakkou", label: "さくらんぼ小学校", emoji: "🎒" },
    { name: "Eggplex", label: "The Eggplex", emoji: "🥚" },
    { name: "DiggersDelving", label: "DiggerDelving", emoji: "🎬" },
    { name: "foidplex", label: "The Foidplex", emoji: "🎬" },
    { name: "The-Brickhouse", label: "The Brickhouse", emoji: "🧱" },
    { name: "Ridgit", label: "The Smileplex", emoji: "😁" },
    { name: "thornsdrivein", label: "Thorn's Drive-In", emoji: "🚗" },
    { name: "theplexwithnoname", label: "The Plex With No Name", emoji: "🏜️" },
    { name: "Holyplex", label: "The Holyplex", emoji: "✝️" },
    { name: "AusPlex", label: "The Ausplex", emoji: "🇦🇺" },
    { name: "bearplex", label: "Bearplex", emoji: "👽" }
  ];

  // Tuned for faster loading while staying safe from rate limits
  const MAX_CONCURRENT = 5;
  const DELAY_BETWEEN_MS = 50;
  const TIMEOUT_MS = 4000;

  // Cache socket server URLs so refreshes are faster
  const serverCache = {};

  function getCurrentChannelName() {
    if (typeof CHANNEL !== "undefined" && CHANNEL && CHANNEL.name) {
      return CHANNEL.name.toLowerCase();
    }
    const match = window.location.pathname.match(/^\/r\/([^\/]+)/i);
    return match ? decodeURIComponent(match[1]).toLowerCase() : "";
  }

  // Reads what is currently playing on the page you're already on (no extra socket!)
  function getCurrentChannelMedia() {
    // 1. Grab the title from the page DOM
    const titleEl = document.getElementById("currenttitle");
    const rawTitle = titleEl ? titleEl.textContent.trim() : "";
    const title = rawTitle && rawTitle !== "Nothing Playing" ? rawTitle : "Nothing playing";

    // 2. Grab media type & id from CyTube's global PLAYER object
    if (typeof PLAYER !== "undefined" && PLAYER && PLAYER.mediaId) {
      return {
        type: PLAYER.mediaType || "",
        id: PLAYER.mediaId,
        title: title
      };
    }

    // 3. Fallback: check the active item in the playlist DOM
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

  function getThumbnailInfo(media) {
    if (!media || !media.id) return { url: null, badge: "OFFLINE" };

    const id = media.id;
    const type = media.type;

    if (type === "yt") {
      return {
        url: `https://img.youtube.com/vi/${id}/mqdefault.jpg`,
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

    if (id.includes("desu.si")) {
      return { url: null, badge: "DESU.SI" };
    }
    if (id.includes("8chan.tv")) {
      return { url: null, badge: "8CHAN.TV" };
    }

    if (type === "dm") {
      return { url: `https://www.dailymotion.com/thumbnail/video/${id}`, badge: "DM" };
    }
    if (type === "vi") {
      return { url: `https://vumbnail.com/${id}.jpg`, badge: "VIMEO" };
    }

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

  async function getServerUrl(channelName) {
    if (serverCache[channelName]) return serverCache[channelName];

    const res = await fetch(`/socketconfig/${encodeURIComponent(channelName)}.json`);
    if (!res.ok) throw new Error(`HTTP ${res.status} on socketconfig`);
    const config = await res.json();
    const servers = config && config.servers ? config.servers : [];
    const server = servers.find((s) => s.secure) || servers[0];
    if (!server || !server.url) return null;

    serverCache[channelName] = server.url;
    return server.url;
  }

  function fetchChannel(ch) {
    return new Promise((resolve) => {
      if (typeof io === "undefined") {
        console.error("[Multiplex] Socket.io (io) is not loaded on this page.");
        resolve();
        return;
      }

      let done = false;
      let tempSocket = null;

      const finish = (media, reason) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        if (reason) console.warn(`[Multiplex] ${ch.name}:`, reason);
        renderCard(ch, media);
        if (tempSocket) {
          try { tempSocket.disconnect(); } catch (e) {}
        }
        resolve();
      };

      const timeout = setTimeout(() => finish(null, "Timed out"), TIMEOUT_MS);

      getServerUrl(ch.name)
        .then((serverUrl) => {
          if (!serverUrl) {
            finish(null, "No socket server URL found in config");
            return;
          }

          tempSocket = io(serverUrl, {
            forceNew: true,
            reconnection: false,
            transports: ["websocket"]
          });

          tempSocket.on("connect", () => {
            tempSocket.emit("joinChannel", { name: ch.name });
          });

          tempSocket.on("changeMedia", (media) => {
            finish(media);
          });

          tempSocket.on("errorMsg", (err) => finish(null, `errorMsg: ${JSON.stringify(err)}`));
          tempSocket.on("connect_error", (err) => finish(null, `connect_error: ${err.message}`));
        })
        .catch((err) => {
          finish(null, `socketconfig failed: ${err.message}`);
        });
    });
  }

  let isRunning = false;

  async function runQueue() {
    if (isRunning) return;
    const grid = document.getElementById("multiplex-grid");
    const status = document.getElementById("multiplex-status");
    if (!grid) return;

    isRunning = true;

    const currentChName = getCurrentChannelName();
    const total = CHANNELS.length;
    let completed = 0;

    // 1. Render the current channel directly from the page (no socket opened)
    const currentCh = CHANNELS.find((ch) => ch.name.toLowerCase() === currentChName);
    if (currentCh) {
      renderCard(currentCh, getCurrentChannelMedia());
      completed++;
    }

    // 2. Fetch all other channels via the queue
    const queue = CHANNELS.filter((ch) => ch.name.toLowerCase() !== currentChName);

    if (status) status.textContent = `Loading ${completed} / ${total}...`;

    async function worker() {
      while (queue.length > 0) {
        const ch = queue.shift();
        await fetchChannel(ch);
        completed++;
        if (status) status.textContent = `Loaded ${completed} / ${total}`;
        if (queue.length > 0) {
          await new Promise((r) => setTimeout(r, DELAY_BETWEEN_MS));
        }
      }
    }

    const workers = [];
    for (let i = 0; i < MAX_CONCURRENT; i++) {
      workers.push(worker());
    }

    await Promise.all(workers);
    if (status) status.textContent = `Showing ${total} channels`;
    isRunning = false;
  }

  function init() {
    const btn = document.getElementById("multiplex-refresh");
    if (btn) btn.addEventListener("click", runQueue);

    // Keep the current channel's card updated live when the media changes
    const currentChName = getCurrentChannelName();
    const currentCh = CHANNELS.find((ch) => ch.name.toLowerCase() === currentChName);
    if (currentCh && typeof socket !== "undefined" && socket && socket.on) {
      socket.on("changeMedia", (media) => {
        renderCard(currentCh, media);
      });
    }

    runQueue();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
