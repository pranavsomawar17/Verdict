let latestState = null;
let countdownTimer = null;
let toastTimer = null;
let eventSource = null;
let authMode = "login"; // "login" | "register"
let activePage = "arena"; // "arena" | "mvp" | "settings"
let selectedColor = null;
let lastMessageCount = 0;
let chatInitialized = false;
let forceScrollToBottom = false;
let lastSessionTopicKey = null;

const el = {
  bootLoader: document.getElementById("boot-loader"),
  bootStatusText: document.getElementById("boot-status-text"),
  bootRetryBtn: document.getElementById("boot-retry-btn"),

  loginPage: document.getElementById("login-page"),
  appShell: document.getElementById("app-shell"),
  authSchedulePill: document.getElementById("auth-schedule-pill"),
  authErrorBanner: document.getElementById("auth-error-banner"),
  welcomeSplash: document.getElementById("welcome-splash"),
  authFormPanel: document.getElementById("auth-form-panel"),
  showLoginBtn: document.getElementById("show-login-btn"),
  showSignupBtn: document.getElementById("show-signup-btn"),
  backToWelcomeBtn: document.getElementById("back-to-welcome-btn"),
  authPanelTitle: document.getElementById("auth-panel-title"),
  googleBtn: document.getElementById("google-signin-btn"),
  googleConfigNote: document.getElementById("google-config-note"),
  loginTabSignin: document.getElementById("login-tab-signin"),
  loginTabRegister: document.getElementById("login-tab-register"),
  loginForm: document.getElementById("login-form"),
  loginEmail: document.getElementById("login-email"),
  loginPassword: document.getElementById("login-password"),
  togglePasswordBtn: document.getElementById("toggle-password-btn"),
  loginNickGroup: document.getElementById("login-nick-group"),
  loginNickname: document.getElementById("login-nickname"),
  loginSubmitBtn: document.getElementById("login-submit-btn"),

  phaseDot: document.getElementById("phase-dot"),
  phaseLabel: document.getElementById("phase-label"),
  countdownClock: document.getElementById("countdown-clock"),
  votingCountdown: document.getElementById("voting-countdown"),
  previewControls: document.getElementById("preview-controls"),
  headerUserBtn: document.getElementById("header-user-btn"),
  myAvatar: document.getElementById("my-avatar"),
  myNickname: document.getElementById("my-nickname"),
  mainContent: document.getElementById("main-content"),
  toast: document.getElementById("toast"),
  toastMessage: document.getElementById("toast-message"),
  toastCloseBtn: document.getElementById("toast-close-btn"),

  pageArena: document.getElementById("page-arena"),
  pageMvp: document.getElementById("page-mvp"),
  pageSettings: document.getElementById("page-settings"),
  mnavArenaLabel: document.getElementById("mnav-arena-label"),

  liveChatView: document.getElementById("live-chat-view"),
  votingView: document.getElementById("voting-view"),
  activeTopicCategory: document.getElementById("active-topic-category"),
  activeTopicTitle: document.getElementById("active-topic-title"),
  activeTopicDesc: document.getElementById("active-topic-desc"),
  chatMsgCount: document.getElementById("chat-msg-count"),
  scrollTopBtn: document.getElementById("scroll-top-btn"),
  scrollBottomBtn: document.getElementById("scroll-bottom-btn"),
  shareLiveBtn: document.getElementById("share-live-btn"),
  newMsgsPill: document.getElementById("new-msgs-pill"),
  chatFeed: document.getElementById("chat-feed"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  chatCharCount: document.getElementById("chat-char-count"),
  chatSendBtn: document.getElementById("chat-send-btn"),

  totalVotesPill: document.getElementById("total-votes-pill"),
  jumpSuggestBtn: document.getElementById("jump-suggest-btn"),
  shareVoteBtn: document.getElementById("share-vote-btn"),
  topicsList: document.getElementById("topics-list"),
  suggestCard: document.getElementById("suggest-card"),
  proposeForm: document.getElementById("propose-form"),
  proposeTitle: document.getElementById("propose-title"),
  proposeCategory: document.getElementById("propose-category"),
  proposeDesc: document.getElementById("propose-desc"),
  proposeSubmitBtn: document.getElementById("propose-submit-btn"),

  mvpStatusPill: document.getElementById("mvp-status-pill"),
  mvpContent: document.getElementById("mvp-content"),
  leaderboardList: document.getElementById("leaderboard-list"),
  hallOfFameList: document.getElementById("hall-of-fame-list"),

  settingsMvpCount: document.getElementById("settings-mvp-count"),
  settingsAvatar: document.getElementById("settings-avatar"),
  colorSwatches: document.getElementById("color-swatches"),
  settingsNickname: document.getElementById("settings-nickname"),
  settingsRerollBtn: document.getElementById("settings-reroll-btn"),
  settingsShowMvp: document.getElementById("settings-show-mvp"),
  settingsCompact: document.getElementById("settings-compact"),
  settingsSound: document.getElementById("settings-sound"),
  settingsSaveBtn: document.getElementById("settings-save-btn"),
  settingsProvider: document.getElementById("settings-provider"),
  settingsEmail: document.getElementById("settings-email"),
  settingsTimezone: document.getElementById("settings-timezone"),
  settingsLogoutBtn: document.getElementById("settings-logout-btn"),
  settingsDeleteBtn: document.getElementById("settings-delete-btn"),

  deleteModal: document.getElementById("delete-modal"),
  deleteCancelBtn: document.getElementById("delete-cancel-btn"),
  deleteConfirmBtn: document.getElementById("delete-confirm-btn"),
};

const pluralRules = new Intl.PluralRules("en");
function pluralize(count, singular, plural) {
  return `${count} ${pluralRules.select(count) === "one" ? singular : plural}`;
}

function dismissToast() {
  clearTimeout(toastTimer);
  el.toast.classList.add("hidden");
}

function showToast(message, type = "error") {
  clearTimeout(toastTimer);
  el.toastMessage.textContent = message;
  el.toast.className = `toast toast-${type}`;
  if (type !== "error") {
    toastTimer = setTimeout(dismissToast, 4000);
  }
}

function playMessageChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 660;
    gain.gain.value = 0.03;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // Ignore autoplay restrictions
  }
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
  span.style.backgroundColor = color || "#f5a524";
  span.textContent = (nickname || "?").slice(0, 2).toUpperCase();
  return span;
}

function setAuthMode(mode) {
  authMode = mode;
  el.loginTabSignin.classList.toggle("active", mode === "login");
  el.loginTabRegister.classList.toggle("active", mode === "register");
  el.loginTabSignin.setAttribute("aria-selected", String(mode === "login"));
  el.loginTabRegister.setAttribute("aria-selected", String(mode === "register"));
  el.loginNickGroup.classList.toggle("hidden", mode === "login");
  el.authPanelTitle.textContent =
    mode === "register" ? "Create your Verdict account" : "Login to Verdict";
  el.loginPassword.setAttribute(
    "autocomplete",
    mode === "register" ? "new-password" : "current-password"
  );
  el.loginSubmitBtn.textContent =
    mode === "register" ? "Sign up with Email" : "Login";
}

function clearAuthFieldErrors() {
  el.authErrorBanner.classList.add("hidden");
  el.loginEmail.removeAttribute("aria-invalid");
  el.loginPassword.removeAttribute("aria-invalid");
}

function openAuthForm(mode) {
  setAuthMode(mode);
  clearAuthFieldErrors();
  el.welcomeSplash.classList.add("hidden");
  el.authFormPanel.classList.remove("hidden");
  el.loginEmail.focus();
}

function showWelcomeSplash() {
  clearAuthFieldErrors();
  el.authFormPanel.classList.add("hidden");
  el.welcomeSplash.classList.remove("hidden");
}

function switchPage(page) {
  activePage = page;
  el.pageArena.classList.toggle("hidden", page !== "arena");
  el.pageMvp.classList.toggle("hidden", page !== "mvp");
  el.pageSettings.classList.toggle("hidden", page !== "settings");

  const titles = {
    arena: "Arena — Verdict",
    mvp: "MVP — Verdict",
    settings: "Settings — Verdict",
  };
  document.title = titles[page] || "Verdict";

  for (const btn of document.querySelectorAll(".dnav-btn, .mnav-btn")) {
    const isActive = btn.dataset.page === page;
    btn.classList.toggle("active", isActive);
    if (isActive) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  }
  if (page === "settings" && latestState?.authenticated) {
    loadSettingsPage();
  }
  el.mainContent?.focus({ preventScroll: true });
}

function updateCountdown() {
  if (!latestState?.clock) return;
  const targetMs = new Date(latestState.clock.nextTransitionAt).getTime();
  const remaining = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
  const formatted = formatDuration(remaining);
  el.countdownClock.textContent = formatted;
  el.votingCountdown.textContent = formatted;

  if (latestState.clock.isChatOpen) {
    el.authSchedulePill.textContent = `🟢 LIVE 5–7 PM • ${formatted}`;
  } else {
    el.authSchedulePill.textContent = `🔒 Voting • 5 PM in ${formatted}`;
  }
}

function renderTopbar(state) {
  const { clock, viewer } = state;
  el.phaseDot.classList.toggle("live", clock.isChatOpen);
  el.phaseLabel.textContent = clock.isChatOpen ? "LIVE 5–7 PM" : "VOTING OPEN";
  el.mnavArenaLabel.textContent = clock.isChatOpen ? "Chat" : "Vote";

  if (viewer) {
    el.myNickname.textContent = viewer.nickname;
    el.myAvatar.style.backgroundColor = viewer.avatarColor;
    el.myAvatar.textContent = viewer.nickname.slice(0, 2).toUpperCase();
    document.body.classList.toggle("density-compact", viewer.settings?.density === "compact");
  }

  if (!state.allowPreview) {
    el.previewControls.classList.add("hidden");
  } else {
    el.previewControls.classList.remove("hidden");
    const activeKey = state.previewMode || "live-clock";
    for (const btn of el.previewControls.querySelectorAll(".chip-btn")) {
      btn.classList.toggle("active", btn.dataset.preview === activeKey);
    }
  }
  updateCountdown();
}

async function shareVerdict(context) {
  const url = window.location.origin;
  const text =
    context === "live"
      ? `Join today's 5–7 PM anonymous debate on Verdict: "${latestState?.activeSession?.topicTitle || "Live Topic"}"`
      : `Vote on today's 5–7 PM debate topic on Verdict! Leading: "${latestState?.leadingTopic?.title || "Pick tonight's topic"}"`;

  if (navigator.share) {
    try {
      await navigator.share({ title: "Verdict — 5–7 PM Debate", text, url });
      return;
    } catch {
      // Fall back to clipboard if cancelled or unavailable
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    showToast("Invite link copied", "success");
  } catch {
    showToast(`Share URL: ${url}`, "info");
  }
}

function buildMessageCard(msg, isMvp, animateEnter) {
  const card = document.createElement("article");
  card.dataset.msgId = msg.id;
  card.className = `msg-card${msg.isMine ? " is-mine" : ""}${isMvp ? " is-mvp" : ""}${animateEnter ? " msg-enter" : ""}`;

  const header = document.createElement("div");
  header.className = "msg-header";

  const author = document.createElement("div");
  author.className = "msg-author";
  author.appendChild(makeAvatar(msg.nickname, msg.avatarColor));

  const nameSpan = document.createElement("span");
  nameSpan.className = "msg-author-name";
  nameSpan.textContent = msg.isMine ? `${msg.nickname} (You)` : msg.nickname;
  author.appendChild(nameSpan);

  const mvpCountBadge = document.createElement("span");
  mvpCountBadge.className = "badge badge-amber msg-mvp-count-badge hidden";
  author.appendChild(mvpCountBadge);

  const mvpTag = document.createElement("span");
  mvpTag.className = "badge badge-live msg-leading-badge hidden";
  mvpTag.textContent = "LEADING TODAY";
  author.appendChild(mvpTag);

  const timeSpan = document.createElement("span");
  timeSpan.className = "msg-time tabular-nums";
  timeSpan.textContent = formatTime(msg.createdAt);

  header.append(author, timeSpan);

  const body = document.createElement("p");
  body.className = "msg-text";
  body.textContent = msg.text;

  const actions = document.createElement("div");
  actions.className = "msg-actions";

  const thumbsBtn = document.createElement("button");
  thumbsBtn.type = "button";
  thumbsBtn.className = "thumbs-btn tabular-nums";
  if (msg.isMine) {
    thumbsBtn.disabled = true;
    thumbsBtn.title = "You cannot thumbs-up your own statement";
  } else {
    thumbsBtn.addEventListener("click", async () => {
      if (thumbsBtn.dataset.pending === "1") return;
      thumbsBtn.dataset.pending = "1";
      try {
        await api(`/api/messages/${encodeURIComponent(msg.id)}/thumbs-up`, {
          method: "POST",
          body: JSON.stringify({}),
        });
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        delete thumbsBtn.dataset.pending;
      }
    });
  }

  const hint = document.createElement("span");
  hint.className = "muted tiny";
  hint.textContent = msg.isMine ? "Your statement" : "Vote best point";

  actions.append(thumbsBtn, hint);
  card.append(header, body, actions);
  updateMessageCard(card, msg, isMvp);
  return card;
}

function updateMessageCard(card, msg, isMvp) {
  card.classList.toggle("is-mine", Boolean(msg.isMine));
  card.classList.toggle("is-mvp", Boolean(isMvp));

  const avatar = card.querySelector(".avatar-dot");
  if (avatar) {
    avatar.style.backgroundColor = msg.avatarColor || "#f5a524";
    avatar.textContent = (msg.nickname || "?").slice(0, 2).toUpperCase();
  }

  const nameSpan = card.querySelector(".msg-author-name");
  if (nameSpan) {
    nameSpan.textContent = msg.isMine ? `${msg.nickname} (You)` : msg.nickname;
  }

  const mvpCountBadge = card.querySelector(".msg-mvp-count-badge");
  if (mvpCountBadge) {
    if (msg.authorMvpCount && msg.authorMvpCount > 0) {
      mvpCountBadge.textContent = `👑 ${msg.authorMvpCount}× MVP`;
      mvpCountBadge.classList.remove("hidden");
    } else {
      mvpCountBadge.classList.add("hidden");
    }
  }

  const leadingBadge = card.querySelector(".msg-leading-badge");
  if (leadingBadge) {
    leadingBadge.classList.toggle("hidden", !isMvp);
  }

  const thumbsBtn = card.querySelector(".thumbs-btn");
  if (thumbsBtn) {
    thumbsBtn.classList.toggle("upvoted", Boolean(msg.hasUpvoted));
    thumbsBtn.textContent = `👍 ${msg.thumbsUp}`;
    if (!msg.isMine) {
      thumbsBtn.setAttribute("aria-pressed", String(Boolean(msg.hasUpvoted)));
      thumbsBtn.setAttribute(
        "aria-label",
        `${msg.hasUpvoted ? "Remove thumbs up from" : "Give thumbs up to"} ${msg.nickname}, currently ${msg.thumbsUp}`
      );
    }
  }
}

function renderChat(state) {
  const { activeSession, messages, liveMvp } = state;
  if (!activeSession) return;

  const sessionKey = `${activeSession.dateKey}:${activeSession.topicId}`;
  if (lastSessionTopicKey !== sessionKey) {
    lastSessionTopicKey = sessionKey;
    chatInitialized = false;
    lastMessageCount = 0;
    el.chatFeed.replaceChildren();
  }

  const wasNearBottom =
    !chatInitialized ||
    el.chatFeed.scrollHeight - el.chatFeed.scrollTop - el.chatFeed.clientHeight < 90;

  el.activeTopicCategory.textContent = activeSession.topicCategory;
  el.activeTopicTitle.textContent = activeSession.topicTitle;
  el.activeTopicDesc.textContent = activeSession.topicDescription || "";
  el.chatMsgCount.textContent = `${pluralize(messages.length, "statement", "statements")} since 5:00 PM`;

  const hasNewMessages = lastMessageCount > 0 && messages.length > lastMessageCount;
  if (state.viewer?.settings?.soundEnabled && hasNewMessages) {
    const newest = messages[messages.length - 1];
    if (!newest.isMine) {
      playMessageChime();
    }
  }
  lastMessageCount = messages.length;

  if (messages.length === 0) {
    chatInitialized = true;
    el.newMsgsPill.classList.add("hidden");
    if (!el.chatFeed.querySelector(".empty-state")) {
      el.chatFeed.replaceChildren();
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent =
        "No statements yet for today's 5–7 PM debate. Take the opening stance!";
      el.chatFeed.appendChild(empty);
    }
    return;
  }

  const existingEmpty = el.chatFeed.querySelector(".empty-state");
  if (existingEmpty) {
    existingEmpty.remove();
  }

  const existingById = new Map();
  for (const node of el.chatFeed.querySelectorAll(".msg-card[data-msg-id]")) {
    existingById.set(node.dataset.msgId, node);
  }
  const activeIds = new Set(messages.map((m) => m.id));
  for (const [id, node] of existingById.entries()) {
    if (!activeIds.has(id)) {
      node.remove();
      existingById.delete(id);
    }
  }

  for (const msg of messages) {
    const isMvp = Boolean(liveMvp && liveMvp.messageId === msg.id && msg.thumbsUp > 0);
    const existing = existingById.get(msg.id);
    if (existing) {
      updateMessageCard(existing, msg, isMvp);
    } else {
      const card = buildMessageCard(msg, isMvp, chatInitialized);
      el.chatFeed.appendChild(card);
    }
  }

  chatInitialized = true;
  if (wasNearBottom || forceScrollToBottom) {
    forceScrollToBottom = false;
    el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
    el.newMsgsPill.classList.add("hidden");
  } else if (hasNewMessages) {
    el.newMsgsPill.classList.remove("hidden");
  }
}

function renderTopics(state) {
  const totalVotes = state.totalTopicVotes || 0;
  el.totalVotesPill.textContent = pluralize(totalVotes, "vote", "votes");
  const maxVotes = Math.max(1, ...state.topics.map((t) => t.votes));
  el.topicsList.replaceChildren();

  state.topics.forEach((topic, idx) => {
    const card = document.createElement("div");
    card.setAttribute("role", "listitem");
    card.className = `topic-card${idx === 0 && topic.votes > 0 ? " leading" : ""}${topic.hasVoted ? " voted" : ""}`;

    const info = document.createElement("div");
    info.className = "topic-info";

    const meta = document.createElement("div");
    meta.className = "topic-meta";

    const catTag = document.createElement("span");
    catTag.className = "badge";
    catTag.textContent = topic.category;
    meta.appendChild(catTag);

    if (idx === 0 && topic.votes > 0) {
      const leadTag = document.createElement("span");
      leadTag.className = "badge badge-amber";
      leadTag.textContent = "#1 LEADING";
      meta.appendChild(leadTag);
    }

    const byTag = document.createElement("span");
    byTag.className = "muted tiny";
    byTag.textContent = `by ${topic.proposedByNickname}`;
    meta.appendChild(byTag);

    const title = document.createElement("h4");
    title.textContent = topic.title;

    const desc = document.createElement("p");
    desc.className = "muted tiny";
    desc.textContent = topic.description;

    const barTrack = document.createElement("div");
    barTrack.className = "vote-bar-track";
    const barFill = document.createElement("div");
    barFill.className = "vote-bar-fill";
    barFill.style.width = totalVotes > 0 ? `${Math.round((topic.votes / maxVotes) * 100)}%` : "0%";
    barTrack.appendChild(barFill);

    info.append(meta, title, desc, barTrack);

    const action = document.createElement("div");
    action.className = "vote-action";

    const count = document.createElement("span");
    count.className = "vote-count tabular-nums";
    count.textContent = `${topic.votes}`;

    const pct = document.createElement("span");
    pct.className = "vote-pct tabular-nums";
    pct.textContent = totalVotes > 0 ? `${Math.round((topic.votes / totalVotes) * 100)}%` : "0%";

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `vote-btn${topic.hasVoted ? " voted" : ""}`;
    btn.setAttribute("aria-pressed", String(Boolean(topic.hasVoted)));
    btn.textContent = topic.hasVoted ? "✓ Voted" : "Vote";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await api("/api/topics/vote", {
          method: "POST",
          body: JSON.stringify({ topicId: topic.id }),
        });
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        btn.disabled = false;
      }
    });

    action.append(count, pct, btn);
    card.append(info, action);
    el.topicsList.appendChild(card);
  });
}

function renderMvpPage(state) {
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
      ? "Post statements and vote 👍 to crown today's MVP."
      : "No MVP crowned yet today. Join at 5:00 PM to compete.";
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
    topicEl.className = "muted tiny";
    topicEl.style.marginTop = "6px";
    topicEl.textContent = `Topic: ${activeTopicTitle || "Daily Debate"}`;

    const quote = document.createElement("div");
    quote.className = "mvp-quote";
    quote.textContent = `"${statement}"`;

    const score = document.createElement("strong");
    score.style.color = "var(--amber)";
    score.className = "tabular-nums";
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
      rank.style.fontWeight = "800";
      rank.style.color = "var(--amber)";
      rank.textContent = `#${idx + 1}`;

      const name = document.createElement("span");
      name.textContent = entry.nickname;

      left.append(rank, makeAvatar(entry.nickname, entry.avatarColor), name);

      const score = document.createElement("span");
      score.style.color = "var(--amber)";
      score.style.fontWeight = "700";
      score.className = "tabular-nums";
      score.textContent = `👍 ${entry.bestStatementThumbsUp}`;

      row.append(left, score);
      el.leaderboardList.appendChild(row);
    });
  }

  el.hallOfFameList.replaceChildren();
  if (!state.hallOfFame || state.hallOfFame.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "Past MVP winners appear here after the 7:00 PM closing bell.";
    el.hallOfFameList.appendChild(empty);
  } else {
    for (const hof of state.hallOfFame) {
      const item = document.createElement("div");
      item.className = "hof-item";

      const meta = document.createElement("small");
      meta.className = "muted";
      meta.textContent = `${hof.dateKey} • ${hof.mvpNickname} (👍 ${hof.thumbsUp})`;

      const topic = document.createElement("strong");
      topic.style.display = "block";
      topic.style.fontSize = "0.86rem";
      topic.textContent = hof.topicTitle;

      const quote = document.createElement("p");
      quote.style.margin = "4px 0 0";
      quote.style.fontSize = "0.86rem";
      quote.textContent = `"${hof.winningStatement}"`;

      item.append(meta, topic, quote);
      el.hallOfFameList.appendChild(item);
    }
  }
}

function updateSettingsAvatarPreview() {
  const nick = el.settingsNickname.value.trim() || latestState?.viewer?.nickname || "?";
  el.settingsAvatar.textContent = nick.slice(0, 2).toUpperCase();
  if (selectedColor) {
    el.settingsAvatar.style.backgroundColor = selectedColor;
  }
}

async function loadSettingsPage() {
  try {
    const s = await api("/api/settings");
    selectedColor = s.avatarColor;
    el.settingsMvpCount.textContent = String(s.mvpCount || 0);
    el.settingsNickname.value = s.nickname;
    updateSettingsAvatarPreview();
    el.settingsShowMvp.checked = s.settings.showMvpCountInChat !== false;
    el.settingsCompact.checked = s.settings.density === "compact";
    el.settingsSound.checked = Boolean(s.settings.soundEnabled);
    el.settingsProvider.textContent =
      s.authProvider === "google" ? "Google OAuth 2.0" : "Encrypted Email";
    el.settingsEmail.textContent = s.maskedEmail;
    el.settingsTimezone.textContent = s.timeZone;

    el.colorSwatches.replaceChildren();
    for (const color of s.avatarColors || []) {
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.setAttribute("role", "radio");
      swatch.setAttribute("aria-checked", String(color === selectedColor));
      swatch.setAttribute("aria-label", `Select avatar color ${color}`);
      swatch.className = `swatch${color === selectedColor ? " active" : ""}`;
      swatch.style.backgroundColor = color;
      swatch.addEventListener("click", () => {
        selectedColor = color;
        updateSettingsAvatarPreview();
        for (const node of el.colorSwatches.querySelectorAll(".swatch")) {
          const active = node === swatch;
          node.classList.toggle("active", active);
          node.setAttribute("aria-checked", String(active));
        }
      });
      el.colorSwatches.appendChild(swatch);
    }
  } catch (err) {
    showToast(err.message, "error");
  }
}

function renderState(state) {
  latestState = state;
  el.bootLoader.classList.add("hidden");
  const authed = Boolean(state.authenticated && state.viewer);

  el.loginPage.classList.toggle("hidden", authed);
  el.appShell.classList.toggle("hidden", !authed);

  if (!authed) {
    el.googleConfigNote.classList.toggle("hidden", Boolean(state.googleSignInEnabled));
    el.googleBtn.classList.toggle("hidden", false);
    updateCountdown();
    return;
  }

  renderTopbar(state);

  if (state.clock.isChatOpen) {
    el.liveChatView.classList.remove("hidden");
    el.votingView.classList.add("hidden");
    renderChat(state);
  } else {
    el.liveChatView.classList.add("hidden");
    el.votingView.classList.remove("hidden");
    renderTopics(state);
  }

  renderMvpPage(state);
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

function checkAuthUrlErrors() {
  const params = new URLSearchParams(window.location.search);
  const err = params.get("authError");
  if (!err) return;
  const messages = {
    google_not_configured:
      "Google Sign-In is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.",
    invalid_oauth_state: "Google sign-in session expired or mismatched. Please try again.",
    google_token_exchange_failed: "Google sign-in failed while verifying authorization code.",
    google_unverified_email: "A verified Google email address is required.",
  };
  el.authErrorBanner.textContent = messages[err] || `Google sign-in error: ${err}`;
  el.authErrorBanner.classList.remove("hidden");
  window.history.replaceState({}, document.title, "/");
}

function openDeleteModal() {
  if (typeof el.deleteModal.showModal === "function") {
    el.deleteModal.showModal();
  } else {
    el.deleteModal.setAttribute("open", "");
  }
  el.deleteCancelBtn.focus();
}

function closeDeleteModal() {
  if (typeof el.deleteModal.close === "function" && el.deleteModal.open) {
    el.deleteModal.close();
  } else {
    el.deleteModal.removeAttribute("open");
  }
  el.settingsDeleteBtn.focus();
}

el.toastCloseBtn.addEventListener("click", dismissToast);
el.showLoginBtn.addEventListener("click", () => openAuthForm("login"));
el.showSignupBtn.addEventListener("click", () => openAuthForm("register"));
el.backToWelcomeBtn.addEventListener("click", showWelcomeSplash);
el.loginTabSignin.addEventListener("click", () => setAuthMode("login"));
el.loginTabRegister.addEventListener("click", () => setAuthMode("register"));

for (const tabBtn of [el.loginTabSignin, el.loginTabRegister]) {
  tabBtn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const nextTab = tabBtn === el.loginTabSignin ? el.loginTabRegister : el.loginTabSignin;
      setAuthMode(nextTab === el.loginTabRegister ? "register" : "login");
      nextTab.focus();
    }
  });
}

el.togglePasswordBtn.addEventListener("click", () => {
  const isPassword = el.loginPassword.type === "password";
  el.loginPassword.type = isPassword ? "text" : "password";
  el.togglePasswordBtn.textContent = isPassword ? "Hide" : "Show";
  el.togglePasswordBtn.setAttribute("aria-pressed", String(isPassword));
  el.togglePasswordBtn.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
});

el.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAuthFieldErrors();

  if (!el.loginEmail.checkValidity()) {
    el.loginEmail.setAttribute("aria-invalid", "true");
    el.authErrorBanner.textContent = "Enter a valid email address such as you@gmail.com.";
    el.authErrorBanner.classList.remove("hidden");
    el.loginEmail.focus();
    return;
  }
  if (!el.loginPassword.checkValidity()) {
    el.loginPassword.setAttribute("aria-invalid", "true");
    el.authErrorBanner.textContent = "Use a password with at least 8 characters.";
    el.authErrorBanner.classList.remove("hidden");
    el.loginPassword.focus();
    return;
  }

  const prevLabel = el.loginSubmitBtn.textContent;
  el.loginSubmitBtn.disabled = true;
  el.loginSubmitBtn.textContent = authMode === "register" ? "Verifying email…" : "Signing in…";
  try {
    const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";
    const payload = {
      email: el.loginEmail.value,
      password: el.loginPassword.value,
      ...(authMode === "register" && el.loginNickname.value.trim()
        ? { nickname: el.loginNickname.value.trim() }
        : {}),
    };
    await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
    el.loginPassword.value = "";
    const next = await api("/api/state");
    renderState(next);
    connectStream();
  } catch (err) {
    el.authErrorBanner.textContent = err.message;
    el.authErrorBanner.classList.remove("hidden");
    if (/password/i.test(err.message)) {
      el.loginPassword.setAttribute("aria-invalid", "true");
      el.loginPassword.focus();
    } else {
      el.loginEmail.setAttribute("aria-invalid", "true");
      el.loginEmail.focus();
    }
  } finally {
    el.loginSubmitBtn.disabled = false;
    el.loginSubmitBtn.textContent = prevLabel;
  }
});

el.headerUserBtn.addEventListener("click", () => switchPage("settings"));

for (const btn of document.querySelectorAll(".dnav-btn, .mnav-btn")) {
  btn.addEventListener("click", () => switchPage(btn.dataset.page));
}

el.scrollTopBtn.addEventListener("click", () => {
  el.chatFeed.scrollTo({ top: 0, behavior: "smooth" });
});

el.scrollBottomBtn.addEventListener("click", () => {
  el.newMsgsPill.classList.add("hidden");
  el.chatFeed.scrollTo({ top: el.chatFeed.scrollHeight, behavior: "smooth" });
  el.chatInput.focus();
});

el.newMsgsPill.addEventListener("click", () => {
  el.newMsgsPill.classList.add("hidden");
  el.chatFeed.scrollTo({ top: el.chatFeed.scrollHeight, behavior: "smooth" });
});

el.chatFeed.addEventListener("scroll", () => {
  if (el.chatFeed.scrollHeight - el.chatFeed.scrollTop - el.chatFeed.clientHeight < 60) {
    el.newMsgsPill.classList.add("hidden");
  }
});

el.chatInput.addEventListener("input", () => {
  const len = el.chatInput.value.length;
  el.chatCharCount.textContent = `${len}/500`;
  el.chatCharCount.classList.toggle("hidden", len < 350);
  el.chatCharCount.classList.toggle("near-limit", len >= 450);
});

el.shareLiveBtn.addEventListener("click", () => shareVerdict("live"));
el.shareVoteBtn.addEventListener("click", () => shareVerdict("vote"));
el.jumpSuggestBtn.addEventListener("click", () => {
  el.suggestCard.scrollIntoView({ behavior: "smooth" });
  el.proposeTitle.focus();
});

el.chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = el.chatInput.value.trim();
  if (!text) return;
  el.chatSendBtn.disabled = true;
  el.chatSendBtn.textContent = "Sending…";
  try {
    forceScrollToBottom = true;
    await api("/api/messages", {
      method: "POST",
      body: JSON.stringify({ text }),
    });
    el.chatInput.value = "";
    el.chatCharCount.classList.add("hidden");
  } catch (err) {
    forceScrollToBottom = false;
    showToast(err.message, "error");
  } finally {
    el.chatSendBtn.disabled = false;
    el.chatSendBtn.textContent = "Send";
  }
});

el.proposeForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  el.proposeSubmitBtn.disabled = true;
  el.proposeSubmitBtn.textContent = "Submitting…";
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
    showToast("Topic suggested and voted", "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    el.proposeSubmitBtn.disabled = false;
    el.proposeSubmitBtn.textContent = "Suggest & Vote";
  }
});

el.settingsNickname.addEventListener("input", updateSettingsAvatarPreview);

el.settingsRerollBtn.addEventListener("click", async () => {
  el.settingsRerollBtn.disabled = true;
  try {
    const res = await api("/api/session/reroll", { method: "POST", body: JSON.stringify({}) });
    el.settingsNickname.value = res.viewer.nickname;
    updateSettingsAvatarPreview();
    showToast(`Nickname updated to ${res.viewer.nickname}`, "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    el.settingsRerollBtn.disabled = false;
  }
});

el.settingsSaveBtn.addEventListener("click", async () => {
  el.settingsSaveBtn.disabled = true;
  el.settingsSaveBtn.textContent = "Saving…";
  try {
    const saved = await api("/api/settings", {
      method: "POST",
      body: JSON.stringify({
        nickname: el.settingsNickname.value,
        avatarColor: selectedColor,
        settings: {
          showMvpCountInChat: el.settingsShowMvp.checked,
          density: el.settingsCompact.checked ? "compact" : "comfortable",
          soundEnabled: el.settingsSound.checked,
        },
      }),
    });
    el.settingsNickname.value = saved.nickname;
    updateSettingsAvatarPreview();
    showToast("Settings saved", "success");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    el.settingsSaveBtn.disabled = false;
    el.settingsSaveBtn.textContent = "Save Settings";
  }
});

el.settingsLogoutBtn.addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST", body: JSON.stringify({}) });
    showWelcomeSplash();
    switchPage("arena");
    const next = await api("/api/state");
    renderState(next);
    connectStream();
  } catch (err) {
    showToast(err.message, "error");
  }
});

el.settingsDeleteBtn.addEventListener("click", openDeleteModal);
el.deleteCancelBtn.addEventListener("click", closeDeleteModal);
el.deleteModal.addEventListener("click", (e) => {
  if (e.target === el.deleteModal) {
    closeDeleteModal();
  }
});
el.deleteModal.addEventListener("cancel", (e) => {
  e.preventDefault();
  closeDeleteModal();
});

el.deleteConfirmBtn.addEventListener("click", async () => {
  el.deleteConfirmBtn.disabled = true;
  el.deleteConfirmBtn.textContent = "Deleting…";
  try {
    await api("/api/account", { method: "DELETE" });
    closeDeleteModal();
    showWelcomeSplash();
    switchPage("arena");
    const next = await api("/api/state");
    renderState(next);
    connectStream();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    el.deleteConfirmBtn.disabled = false;
    el.deleteConfirmBtn.textContent = "Delete account";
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
      showToast(err.message, "error");
    }
  });
}

async function bootApp() {
  el.bootRetryBtn.classList.add("hidden");
  el.bootStatusText.textContent = "Entering Verdict…";
  try {
    checkAuthUrlErrors();
    setAuthMode("login");
    const initial = await api("/api/state");
    renderState(initial);
    connectStream();
    if (!countdownTimer) {
      countdownTimer = setInterval(updateCountdown, 1000);
    }
  } catch (err) {
    el.bootStatusText.textContent = `Unable to connect (${err.message})`;
    el.bootRetryBtn.classList.remove("hidden");
  }
}

el.bootRetryBtn.addEventListener("click", bootApp);
bootApp();
