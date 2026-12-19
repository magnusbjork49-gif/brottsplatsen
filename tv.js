import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, set, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

// Skapa rumskod
const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const roomCode = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");

document.getElementById("room-code").textContent = roomCode;
document.getElementById("room-code-inline").textContent = roomCode;

// Rita QR-kod till play.html?room=XXXX
const basePath = window.location.pathname.endsWith("/")
  ? window.location.pathname
  : window.location.pathname.replace(/[^/]+$/, "");
const joinUrl = `${window.location.origin}${basePath}play.html?room=${roomCode}`;
new QRCode(document.getElementById("qrcode"), { text: joinUrl, width: 220, height: 220 });

let selectedCase = null;
let currentPhaseIndex = 0;
let players = {};
let votes = {};

const roomRef = ref(db, `rooms/${roomCode}`);
set(roomRef, { status: "lobby", phaseIndex: 0, phaseTitle: "Väntar i lobbyn", options: [] });

// Läs in tillgängliga fall från cases/index.json
async function loadCases() {
  const res = await fetch("cases/index.json");
  const list = await res.json();
  const container = document.getElementById("case-list");
  container.innerHTML = "";

  for (const item of list) {
    const caseData = await (await fetch(item.file)).json();
    const el = document.createElement("div");
    el.className = "case-item";
    el.innerHTML = `<h3>${caseData.title}</h3><p>${caseData.summary}</p>`;
    el.onclick = () => {
      document.querySelectorAll(".case-item").forEach(c => c.classList.remove("selected"));
      el.classList.add("selected");
      selectedCase = caseData;
      document.getElementById("start-btn").disabled = false;
    };
    container.appendChild(el);
  }
}
loadCases();

// Lyssna på anslutna spelare
onValue(ref(db, `rooms/${roomCode}/players`), snap => {
  players = snap.val() || {};
  const names = Object.values(players).map(p => p.name);
  document.getElementById("player-list").textContent = names.length ? names.join(", ") : "Väntar på spelare...";
});

// Lyssna på röster
onValue(ref(db, `rooms/${roomCode}/votes`), snap => {
  votes = snap.val() || {};
  if (selectedCase && !document.getElementById("game-view").classList.contains("hidden")) {
    renderPhase(false);
  }
});

// Lyssna på flaggor ("Motsägelse!" / "Intressant!")
const seenFlags = new Set();
onValue(ref(db, `rooms/${roomCode}/flags`), snap => {
  const data = snap.val() || {};
  const overlay = document.getElementById("flag-overlay");
  Object.entries(data).forEach(([id, flag]) => {
    if (seenFlags.has(id)) return;
    seenFlags.add(id);
    const toast = document.createElement("div");
    toast.className = "flag-toast";
    toast.textContent = `${flag.player}: ${flag.text}`;
    overlay.appendChild(toast);
    setTimeout(() => toast.remove(), 4500);
  });
});

document.getElementById("start-btn").onclick = () => {
  if (!selectedCase) return;
  document.getElementById("lobby-view").classList.add("hidden");
  document.getElementById("game-view").classList.remove("hidden");
  currentPhaseIndex = 0;
  renderPhase(true);
};

function escapeAttr(val) {
  return String(val ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function isSafeUrl(url) {
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function renderMedia(mediaList) {
  if (!Array.isArray(mediaList) || !mediaList.length) return "";

  const cards = mediaList.map(item => {
    if (!item || typeof item !== "object") return "";
    const title = item.title ? `<div class="media-title">${escapeAttr(item.title)}</div>` : "";

    if (item.type === "youtube" && item.videoId) {
      const id = String(item.videoId).replace(/[^a-zA-Z0-9_-]/g, "");
      const start = Number.isFinite(Number(item.start)) ? `&start=${Math.max(0, Math.floor(Number(item.start)))}` : "";
      return `<div class="media-card">
        ${title}
        <iframe
          src="https://www.youtube-nocookie.com/embed/${id}?rel=0${start}"
          title="${escapeAttr(item.title || "YouTube-ledtråd")}"
          loading="lazy"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowfullscreen
        ></iframe>
      </div>`;
    }

    if (item.type === "spotify" && item.trackId) {
      const id = String(item.trackId).replace(/[^a-zA-Z0-9]/g, "");
      return `<div class="media-card">
        ${title}
        <iframe
          src="https://open.spotify.com/embed/track/${id}"
          height="152"
          loading="lazy"
          allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        ></iframe>
      </div>`;
    }

    if (item.type === "audio" && item.url && isSafeUrl(item.url)) {
      return `<div class="media-card">
        ${title}
        <audio controls preload="metadata" src="${escapeAttr(item.url)}"></audio>
      </div>`;
    }

    if (item.type === "image" && item.url && isSafeUrl(item.url)) {
      return `<div class="media-card">
        ${title}
        <img src="${escapeAttr(item.url)}" alt="${escapeAttr(item.title || "Ledtråd")}" />
      </div>`;
    }

    return "";
  }).filter(Boolean);

  return cards.length ? `<div class="media-grid">${cards.join("")}</div>` : "";
}

function renderPhase(pushToDb) {
  const phase = selectedCase.phases[currentPhaseIndex];
  const gameView = document.getElementById("game-view");

  if (pushToDb) {
    set(ref(db, `rooms/${roomCode}/votes`), {});
    set(ref(db, `rooms/${roomCode}/phaseTitle`), phase.title);
    set(ref(db, `rooms/${roomCode}/options`), phase.options ? phase.options.map(o => o.label) : []);
  }

  const voteCounts = {};
  Object.values(votes).forEach(v => {
    voteCounts[v] = (voteCounts[v] || 0) + 1;
  });

  let html = `<div class="phase-card">
    <h2>${escapeAttr(phase.title)}</h2>
    <p class="phase-desc">${escapeAttr(phase.text)}</p>
    ${renderMedia(phase.media)}`;

  if (phase.options && phase.options.length) {
    html += `<div class="options-grid">`;
    phase.options.forEach(opt => {
      const count = voteCounts[opt.label] || 0;
      html += `<div class="tv-option">
        <strong>${escapeAttr(opt.label)}</strong>
        <div class="votes">${count} ${count === 1 ? "röst" : "röster"}</div>
      </div>`;
    });
    html += `</div>`;
  }

  html += `<div id="reveal-area"></div>`;

  if (phase.options && phase.options.length) {
    html += `<button id="reveal-btn" class="primary-btn" style="margin-bottom:0.75rem;">Visa resultat för flest röster</button>`;
  }

  if (currentPhaseIndex < selectedCase.phases.length - 1) {
    html += `<button id="next-phase-btn" class="primary-btn">Nästa fas →</button>`;
  } else {
    html += `<button id="restart-btn" class="primary-btn">Tillbaka till lobbyn</button>`;
  }

  html += `</div>`;
  gameView.innerHTML = html;

  const revealBtn = document.getElementById("reveal-btn");
  if (revealBtn) {
    revealBtn.onclick = () => {
      const sorted = [...phase.options].sort((a, b) => (voteCounts[b.label] || 0) - (voteCounts[a.label] || 0));
      const winner = sorted[0];
      document.getElementById("reveal-area").innerHTML = `<div class="reveal-box">
        <strong>${escapeAttr(winner.label)}:</strong><br>${escapeAttr(winner.result)}
        ${renderMedia(winner.media)}
      </div>`;
    };
  }

  const nextBtn = document.getElementById("next-phase-btn");
  if (nextBtn) {
    nextBtn.onclick = () => {
      currentPhaseIndex++;
      renderPhase(true);
    };
  }

  const restartBtn = document.getElementById("restart-btn");
  if (restartBtn) {
    restartBtn.onclick = () => window.location.reload();
  }
}
