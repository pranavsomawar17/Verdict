let latestState = null;
let countdownTimer = null;
let eventSource = null;
let authMode = "register"; // "register" | "login"
let activeMobileTab = "arena";

const el = {
  authTopbarGuest: document.getElementById("auth-topbar-guest"),
  openAuthBtn: document.getElementById("open-auth-btn"),
  identityPill: document.getElementById("identity-pill"),
  myAvatar: document.getElementById("my-avatar"),
  myNickname: document.getElementById("my-nickname"),
  rerollBtn: document.getElementById("reroll-nick-btn"),
  editNickBtn: document.getElementById("edit-nick-btn"),
  logoutBtn: document.getElementById("logout-btn"),
  nickEditor: document.getElementById("nick-editor"),
  nickForm: document.getElementById("nick-form"),
  nickInput: document.getElementById("nick-input"),
  cancelNickBtn: document.getElementById("cancel-nick-btn"),
  previewControls: document.getElementById("preview-controls"),
  phaseBadge: document.getElementById("phase-badge"),
  phaseHeadline: document.getElementById("phase-headline"),
  phaseSubtext: document.getElementById("phase-subtext"),
  countdownLabel: document.getElementById("countdown-label"),
  countdownClock: document.getElementById("countdown-clock"),
  toast: document.getElementById("toast"),
  authGate: document.getElementById("auth-gate"),
  tabRegister: document.getElementById("tab-register"),
  tabLogin: document.getElementById("tab-login"),
  authForm: document.getElementById("auth-form"),
  authEmail: document.getElementById("auth-email"),
  authPassword: document.getElementById("auth-password"),
  authNickGroup: document.getElementById("auth-nick-group"),
  authNickname: document.getElementById("auth-nickname"),
  authSubmitBtn: document.getElementById("auth-submit-btn"),
  liveChatPanel: document.getElementById("live-chat-panel"),
  votingPanel: document.getElementById("voting-panel"),
  activeTopicCategory: document.getElementById("active-topic-category"),
  activeTopicTitle: document.getElementById("active-topic-title"),
  activeTopicDesc: document.getElementById("active-topic-desc"),
  chatFeed: document.getElementById("chat-feed"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  topicsList: document.getElementById("topics-list"),
  proposeForm: document.getElementById("propose-form"),
  proposeTitle: document.getElementById("propose-title"),
  proposeCategory: document.getElementById("propose-category"),
  proposeDesc: document.getElementById("propose-desc"),
  mvpStatusPill: document.getElementById("mvp-status-pill"),
  mvpContent: document.getElementById("mvp-content"),
  leaderboardList: document.getElementById("leaderboard-list"),
  hallOfFameList: document.getElementById("hall-of-fame-list"),
  mobileProfileBody: document.getElementById("mobile-profile-body"),
  viewArena: document.getElementById("tab-view-arena"),
  viewMvp: document.getElementById("tab-view-mvp"),
  viewProfile: document.getElementById("tab-view-profile"),
};

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove("hidden");
  setTimeout(() => {
    el.toast.classList.add("hidden");
  }, 4200);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = String(Math.floor(s / 3600)).padStart(2, "0");
  const mins = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const secs = String(s % 60).padStart(2, "0");
  return `${hrs}:${mins}:${secs}`;
}

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function makeAvatar(nickname, color) {
  const span = document.createElement("span");
  span.className = "avatar-dot";
  span.style.backgroundColor = color || "#ffb703";
  span.textContent = (nickname || "?").slice(0, 2).toUpperCase();
  return span;
}

function updateCountdown() {
  if (!latestState?.clock) return;
  const targetMs = new Date(latestState.clock.nextTransitionAt).getTime();
  const remaining = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
  el.countdownClock.textContent = formatDuration(remaining);
}

function setAuthMode(mode) {
  authMode = mode;
  el.tabRegister.classList.toggle("active", mode === "register");
  el.tabLogin.classList.toggle("active", mode === "login");
  el.authNickGroup.classList.toggle("hidden", mode === "login");
  el.authPassword.setAttribute(
    "autocomplete",
    mode === "register" ? "new-password" : "current-password"
  );
  el.authSubmitBtn.textContent =
    mode === "register" ? "Create Encrypted Account & Enter" : "Sign In with Email";
}

function switchMobileTab(tab) {
  activeMobileTab = tab;
  el.viewArena.classList.toggle("active", tab === "arena");
  el.viewMvp.classList.toggle("active", tab === "mvp");
  el.viewProfile.classList.toggle("active", tab === "profile");
  for (const btn of document.querySelectorAll(".nav-tab")) {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  }
}

function renderAuthState(state) {
  const authed = Boolean(state.authenticated && state.viewer);
  el.authTopbarGuest.classList.toggle("hidden", authed);
  el.identityPill.classList.toggle("hidden", !authed);
  el.authGate.classList.toggle("hidden", authed);

  if (authed) {
    el.myNickname.textContent = state.viewer.nickname;
    el.myAvatar.style.backgroundColor = state.viewer.avatarColor;
    el.myAvatar.textContent = state.viewer.nickname.slice(0, 2).toUpperCase();
  }

  renderMobileProfile(state);
}

function renderMobileProfile(state) {
  el.mobileProfileBody.replaceChildren();
  if (!state.authenticated || !state.viewer) {
    const info = document.createElement("p");
    info.className = "muted";
    info.textContent = "Sign in with your email ID above to vote, debate, and earn MVP.";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "primary-btn";
    btn.textContent = "Go to Email Login";
    btn.addEventListener("click", () => {
      switchMobileTab("arena");
      el.authEmail.focus();
    });
    el.mobileProfileBody.append(info, btn);
    return;
  }

  const card = document.createElement("div");
  card.className = "msg-card";

  const row = document.createElement("div");
  row.className = "msg-author";
  row.append(makeAvatar(state.viewer.nickname, state.viewer.avatarColor));
  const nick = document.createElement("strong");
  nick.textContent = state.viewer.nickname;
  row.appendChild(nick);

  const emailNote = document.createElement("p");
  emailNote.className = "muted";
  emailNote.textContent = `Private encrypted email: ${state.viewer.maskedEmail} (never visible to others)`;

  const actions = document.createElement("div");
  actions.className = "propose-row";

  const reroll = document.createElement("button");
  reroll.type = "button";
  reroll.className = "ghost-btn";
  reroll.textContent = "🎲 Reroll Nickname";
  reroll.addEventListener("click", handleReroll);

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "ghost-btn";
  edit.textContent = "Edit Nickname";
  edit.addEventListener("click", () => {
    el.nickInput.value = state.viewer.nickname;
    el.nickEditor.classList.remove("hidden");
    el.nickInput.focus();
  });

  const logout = document.createElement("button");
  logout.type = "button";
  logout.className = "ghost-btn";
  logout.textContent = "Sign Out";
  logout.addEventListener("click", handleLogout);

  actions.append(reroll, edit, logout);
  card.append(row, emailNote, actions);
  el.mobileProfileBody.appendChild(card);
}

function renderPreviewControls(state) {
  if (!state.allowPreview) {
    el.previewControls.classList.add("hidden");
    return;
  }
  el.previewControls.classList.remove("hidden");
  const activeKey = state.previewMode || "live-clock";
  for (const btn of el.previewControls.querySelectorAll(".chip-btn")) {
    btn.classList.toggle("active", btn.dataset.preview === activeKey);
  }
}

function renderPhaseHeader(state) {
  const { clock, leadingTopic, activeSession } = state;
  if (clock.isChatOpen) {
    el.phaseBadge.textContent = "🟢 VERDICT LIVE • 5:00 PM – 7:00 PM";
    el.phaseBadge.className = "phase-badge live";
    el.phaseHeadline.textContent = activeSession
      ? `Debating: ${activeSession.topicTitle}`
      : "Live 2-Hour Debate Open";
    el.phaseSubtext.textContent =
      "Chat is open to all under anonymous nicknames. Give 👍 to the sharpest statements to crown today's MVP!";
    el.countdownLabel.textContent = "CHAT CLOSES IN";
  } else {
    el.phaseBadge.textContent = "🔒 CHAT LOCKED • TOPIC VOTING OPEN";
    el.phaseBadge.className = "phase-badge voting";
    el.phaseHeadline.textContent = leadingTopic
      ? `Leading Topic for 5 PM: ${leadingTopic.title}`
      : "Vote on Tonight's Controversial Topic";
    el.phaseSubtext.textContent =
      "Chat only works 5:00 PM – 7:00 PM. Vote now — the highest-voted topic opens at 5:00 PM!";
    el.countdownLabel.textContent = "ARENA OPENS IN";
  }
  updateCountdown();
}

function renderChat(state) {
  const { activeSession, messages, liveMvp } = state;
  if (!activeSession) return;

  el.activeTopicCategory.textContent = activeSession.topicCategory;
  el.activeTopicTitle.textContent = activeSession.topicTitle;
  el.activeTopicDesc.textContent = activeSession.topicDescription || "";

  el.chatFeed.replaceChildren();
  if (messages.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent =
      "No statements yet for today's 5–7 PM debate. Sign in with your email and drop the opening statement!";
    el.chatFeed.appendChild(empty);
    return;
  }

  for (const msg of messages) {
    const card = document.createElement("article");
    const isMvp = liveMvp && liveMvp.messageId === msg.id && msg.thumbsUp > 0;
    card.className = `msg-card${msg.isMine ? " is-mine" : ""}${isMvp ? " is-mvp" : ""}`;

    const header = document.createElement("div");
    header.className = "msg-header";

    const author = document.createElement("div");
    author.className = "msg-author";
    author.appendChild(makeAvatar(msg.nickname, msg.avatarColor));

    const nameSpan = document.createElement("span");
    nameSpan.textContent = msg.isMine ? `${msg.nickname} (You)` : msg.nickname;
    author.appendChild(nameSpan);

    if (isMvp) {
      const mvpTag = document.createElement("span");
      mvpTag.className = "tag tag-hot";
      mvpTag.textContent = "👑 MVP LEADER";
      author.appendChild(mvpTag);
    }

    const timeSpan = document.createElement("span");
    timeSpan.className = "msg-time";
    timeSpan.textContent = formatTime(msg.createdAt);

    header.append(author, timeSpan);

    const body = document.createElement("p");
    body.className = "msg-text";
    body.textContent = msg.text;

    const actions = document.createElement("div");
    actions.className = "msg-actions";

    const thumbsBtn = document.createElement("button");
    thumbsBtn.type = "button";
    thumbsBtn.className = `thumbs-btn${msg.hasUpvoted ? " upvoted" : ""}`;
    thumbsBtn.textContent = `👍 ${msg.thumbsUp}`;
    if (msg.isMine) {
      thumbsBtn.disabled = true;
      thumbsBtn.title = "You cannot thumbs-up your own statement";
    } else {
      thumbsBtn.addEventListener("click", async () => {
        if (!state.authenticated) {
          showToast("Sign in with your email ID to vote thumbs up.");
          el.authEmail.focus();
          return;
        }
        try {
          await api(`/api/messages/${encodeURIComponent(msg.id)}/thumbs-up`, {
            method: "POST",
            body: JSON.stringify({}),
          });
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    const hint = document.createElement("span");
    hint.className = "muted";
    hint.textContent = msg.isMine ? "Your statement" : "Tap 👍 if this wins the topic";

    actions.append(thumbsBtn, hint);
    card.append(header, body, actions);
    el.chatFeed.appendChild(card);
  }

  el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
}

function renderTopics(state) {
  const maxVotes = Math.max(1, ...state.topics.map((t) => t.votes));
  el.topicsList.replaceChildren();

  state.topics.forEach((topic, idx) => {
    const card = document.createElement("div");
    card.className = `topic-card${idx === 0 ? " leading" : ""}${topic.hasVoted ? " voted" : ""}`;

    const info = document.createElement("div");
    info.className = "topic-info";

    const meta = document.createElement("div");
    meta.className = "topic-meta";

    const catTag = document.createElement("span");
    catTag.className = "tag";
    catTag.textContent = topic.category;
    meta.appendChild(catTag);

    if (idx === 0) {
      const leadTag = document.createElement("span");
      leadTag.className = "tag tag-hot";
      leadTag.textContent = "🔥 #1 LEADING FOR 5 PM";
      meta.appendChild(leadTag);
    }

    const byTag = document.createElement("span");
    byTag.className = "muted";
    byTag.textContent = `by ${topic.proposedByNickname}`;
    meta.appendChild(byTag);

    const title = document.createElement("h4");
    title.textContent = topic.title;

    const desc = document.createElement("p");
    desc.className = "muted";
    desc.textContent = topic.description;

    const barTrack = document.createElement("div");
    barTrack.className = "vote-bar-track";
    const barFill = document.createElement("div");
    barFill.className = "vote-bar-fill";
    barFill.style.width = `${Math.round((topic.votes / maxVotes) * 100)}%`;
    barTrack.appendChild(barFill);

    info.append(meta, title, desc, barTrack);

    const action = document.createElement("div");
    action.className = "vote-action";

    const count = document.createElement("span");
    count.className = "vote-count";
    count.textContent = `${topic.votes}`;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `vote-btn${topic.hasVoted ? " voted" : ""}`;
    btn.textContent = topic.hasVoted ? "✓ Voted" : "Vote";
    btn.addEventListener("click", async () => {
      if (!state.authenticated) {
        showToast("Sign in with your email ID to vote on topics.");
        el.authEmail.focus();
        return;
      }
      try {
        await api("/api/topics/vote", {
          method: "POST",
          body: JSON.stringify({ topicId: topic.id }),
        });
      } catch (err) {
        showToast(err.message);
      }
    });

    action.append(count, btn);
    card.append(info, action);
    el.topicsList.appendChild(card);
  });
}

function renderSidebar(state) {
  const mvpCard = document.querySelector('.mvp-card');
  if (mvpCard) {
    mvpCard.classList.toggle('hidden-during-chat', state.clock.isChatOpen);
  }

  el.mvpContent.replaceChildren();
  const activeMvp = state.clock.isChatOpen ? state.liveMvp : state.latestMvpOfTheDay;
  const activeTopicTitle = state.clock.isChatOpen
    ? state.activeSession?.topicTitle
    : state.latestMvpOfTheDay?.topicTitle;

  el.mvpStatusPill.textContent = state.clock.isChatOpen ? "LIVE LEADER" : "MVP OF THE DAY";

  if (!activeMvp) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = state.clock.isChatOpen
      ? "Post statements and vote 👍 to crown today's MVP!"
      : "No MVP crowned yet today. Join at 5:00 PM to compete!";
    el.mvpContent.appendChild(p);
  } else {
    const nick = activeMvp.nickname || activeMvp.mvpNickname;
    const color = activeMvp.avatarColor || activeMvp.mvpAvatarColor;
    const statement = activeMvp.statement || activeMvp.winningStatement;

    const row = document.createElement("div");
    row.className = "msg-author";
    row.appendChild(makeAvatar(nick, color));
    const nameEl = document.createElement("strong");
    nameEl.textContent = nick;
    row.appendChild(nameEl);

    const topicEl = document.createElement("p");
    topicEl.className = "muted";
    topicEl.style.marginTop = "6px";
    topicEl.textContent = `Topic: ${activeTopicTitle || "Daily Debate"}`;

    const quote = document.createElement("div");
    quote.className = "mvp-quote";
    quote.textContent = `"${statement}"`;

    const score = document.createElement("strong");
    score.style.color = "var(--gold)";
    score.textContent = `👍 ${activeMvp.thumbsUp} Thumbs Up`;

    el.mvpContent.append(row, topicEl, quote, score);
  }

  el.leaderboardList.replaceChildren();
  if (!state.leaderboard || state.leaderboard.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Standings appear during the 5:00 PM – 7:00 PM debate.";
    el.leaderboardList.appendChild(empty);
  } else {
    state.leaderboard.forEach((entry, idx) => {
      const row = document.createElement("div");
      row.className = "leader-row";

      const left = document.createElement("div");
      left.className = "leader-left";

      const rank = document.createElement("span");
      rank.className = "leader-rank";
      rank.textContent = `#${idx + 1}`;

      const name = document.createElement("span");
      name.textContent = entry.nickname;

      left.append(rank, makeAvatar(entry.nickname, entry.avatarColor), name);

      const score = document.createElement("span");
      score.className = "leader-score";
      score.textContent = `👍 ${entry.bestStatementThumbsUp} (best)`;

      row.append(left, score);
      el.leaderboardList.appendChild(row);
    });
  }

  el.hallOfFameList.replaceChildren();
  if (!state.hallOfFame || state.hallOfFame.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Past MVP winners appear here after each 7:00 PM closing bell.";
    el.hallOfFameList.appendChild(empty);
  } else {
    for (const hof of state.hallOfFame) {
      const item = document.createElement("div");
      item.className = "hof-item";

      const meta = document.createElement("small");
      meta.textContent = `${hof.dateKey} • ${hof.mvpNickname} (👍 ${hof.thumbsUp})`;

      const topic = document.createElement("strong");
      topic.style.fontSize = "0.85rem";
      topic.textContent = hof.topicTitle;

      const quote = document.createElement("p");
      quote.textContent = `"${hof.winningStatement}"`;

      item.append(meta, topic, quote);
      el.hallOfFameList.appendChild(item);
    }
  }
}

function renderState(state) {
  latestState = state;
  renderAuthState(state);
  renderPreviewControls(state);
  renderPhaseHeader(state);

  if (state.clock.isChatOpen) {
    el.liveChatPanel.classList.remove("hidden");
    el.votingPanel.classList.add("hidden");
    renderChat(state);
  } else {
    el.liveChatPanel.classList.add("hidden");
    el.votingPanel.classList.remove("hidden");
    renderTopics(state);
  }

  renderSidebar(state);
}

function connectStream() {
  if (eventSource) {
    eventSource.close();
  }
  eventSource = new EventSource("/api/stream");
  eventSource.addEventListener("state", (event) => {
    const snapshot = JSON.parse(event.data);
    renderState(snapshot);
  });
}

async function handleReroll() {
  try {
    await api("/api/session/reroll", { method: "POST", body: JSON.stringify({}) });
  } catch (err) {
    showToast(err.message);
  }
}

async function handleLogout() {
  try {
    await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    const next = await api("/api/state");
    renderState(next);
    connectStream();
  } catch (err) {
    showToast(err.message);
  }
}

el.tabRegister.addEventListener("click", () => setAuthMode("register"));
el.tabLogin.addEventListener("click", () => setAuthMode("login"));
el.openAuthBtn.addEventListener("click", () => {
  switchMobileTab("arena");
  el.authGate.scrollIntoView({ behavior: "smooth" });
  el.authEmail.focus();
});

el.authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const payload = {
      email: el.authEmail.value,
      password: el.authPassword.value,
      ...(authMode === "register" && el.authNickname.value.trim()
        ? { nickname: el.authNickname.value.trim() }
        : {}),
    };
    await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
    el.authPassword.value = "";
    const next = await api("/api/state");
    renderState(next);
    connectStream();
  } catch (err) {
    showToast(err.message);
  }
});

el.rerollBtn.addEventListener("click", handleReroll);
el.logoutBtn.addEventListener("click", handleLogout);

el.editNickBtn.addEventListener("click", () => {
  el.nickInput.value = el.myNickname.textContent || "";
  el.nickEditor.classList.remove("hidden");
  el.nickInput.focus();
});

el.cancelNickBtn.addEventListener("click", () => {
  el.nickEditor.classList.add("hidden");
});

el.nickForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/session/nickname", {
      method: "POST",
      body: JSON.stringify({ nickname: el.nickInput.value }),
    });
    el.nickEditor.classList.add("hidden");
  } catch (err) {
    showToast(err.message);
  }
});

el.chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!latestState?.authenticated) {
    showToast("Please sign in with your email ID first.");
    el.authEmail.focus();
    return;
  }
  const text = el.chatInput.value.trim();
  if (!text) return;
  try {
    await api("/api/messages", {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    el.chatInput.value = "";
  } catch (err) {
    showToast(err.message);
  }
});

el.proposeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!latestState?.authenticated) {
    showToast("Please sign in with your email ID first.");
    el.authEmail.focus();
    return;
  }
  try {
    await api("/api/topics/propose", {
      method: "POST",
      body: JSON.stringify({
        title: el.proposeTitle.value,
        category: el.proposeCategory.value,
        description: el.proposeDesc.value,
      }),
    });
    el.proposeTitle.value = "";
    el.proposeDesc.value = "";
    showToast("Topic submitted and voted!");
  } catch (err) {
    showToast(err.message);
  }
});

for (const btn of el.previewControls.querySelectorAll(".chip-btn")) {
  btn.addEventListener("click", async () => {
    const raw = btn.dataset.preview;
    const mode = raw === "live-clock" ? null : raw;
    try {
      await api("/api/preview", {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
    } catch (err) {
      showToast(err.message);
    }
  });
}

for (const navBtn of document.querySelectorAll(".nav-tab")) {
  navBtn.addEventListener("click", () => {
    switchMobileTab(navBtn.dataset.tab);
  });
}

(async () => {
  try {
    setAuthMode("register");
    const initial = await api("/api/state");
    renderState(initial);
    connectStream();
    countdownTimer = setInterval(updateCountdown, 1000);
  } catch (err) {
    showToast(err.message);
  }
})();
