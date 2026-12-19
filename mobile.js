import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, set, onValue, push } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

const params = new URLSearchParams(window.location.search);
const roomInput = document.getElementById("input-room");
if (params.get("room")) roomInput.value = params.get("room").toUpperCase();

let roomCode = "";
let playerName = "";
const playerId = Math.random().toString(36).slice(2, 9);

document.getElementById("join-btn").onclick = () => {
  roomCode = roomInput.value.trim().toUpperCase();
  playerName = document.getElementById("input-name").value.trim() || "Detektiv";
  if (roomCode.length !== 4) return;

  set(ref(db, `rooms/${roomCode}/players/${playerId}`), { name: playerName });

  document.getElementById("join-view").classList.add("hidden");
  document.getElementById("controller-view").classList.remove("hidden");

  onValue(ref(db, `rooms/${roomCode}/phaseTitle`), snap => {
    document.getElementById("mobile-phase-label").textContent = snap.val() || "Väntar på TV:n...";
  });

  onValue(ref(db, `rooms/${roomCode}/options`), snap => {
    const options = snap.val() || [];
    const container = document.getElementById("mobile-options");
    container.innerHTML = "";
    options.forEach(label => {
      const btn = document.createElement("button");
      btn.className = "vote-btn";
      btn.textContent = label;
      btn.onclick = () => {
        document.querySelectorAll(".vote-btn").forEach(b => b.classList.remove("selected"));
        btn.classList.add("selected");
        set(ref(db, `rooms/${roomCode}/votes/${playerId}`), label);
      };
      container.appendChild(btn);
    });
  });
};

document.querySelectorAll(".flag-btn").forEach(btn => {
  btn.onclick = () => {
    if (!roomCode) return;
    push(ref(db, `rooms/${roomCode}/flags`), {
      player: playerName,
      text: btn.dataset.flag
    });
  };
});
