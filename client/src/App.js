import React, { useState, useEffect, useRef, useCallback } from "react";
import io from "socket.io-client";
import EmojiPicker from "emoji-picker-react";
import "./App.css";

const API = "https://bacteriologically-otic-britni.ngrok-free.dev";

/* ─── helpers ─── */
function formatTime(ts) {
  return new Date(ts || Date.now()).toLocaleTimeString("en-IN", {
    hour: "2-digit", minute: "2-digit", hour12: true,
  });
}
function formatDate(ts) {
  const d = new Date(ts || Date.now()), today = new Date();
  const yest = new Date(today); yest.setDate(yest.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yest.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}
function groupByDate(msgs) {
  const out = []; let last = null;
  msgs.forEach(m => {
    const ds = formatDate(m.timestamp);
    if (ds !== last) { out.push({ _date: true, label: ds }); last = ds; }
    out.push(m);
  });
  return out;
}
function fmtSize(b) {
  if (!b) return "";
  if (b < 1024) return b + " B";
  if (b < 1048576) return (b / 1024).toFixed(1) + " KB";
  return (b / 1048576).toFixed(1) + " MB";
}
function fmtRecTime(s) {
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/* ─── Avatar ─── */
function Avatar({ name, size = 38 }) {
  const pal = ["#25D366","#128C7E","#34B7F1","#9C27B0","#E91E63","#FF5722","#607D8B","#F59E0B","#06B6D4","#8B5CF6"];
  const bg = pal[(name?.charCodeAt(0) || 0) % pal.length];
  return (
    <div style={{ width: size, height: size, borderRadius: "50%", background: bg, display: "flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.37, fontWeight: 700, color: "#fff", flexShrink: 0, userSelect: "none" }}>
      {(name || "?").slice(0, 2).toUpperCase()}
    </div>
  );
}

/* ─── Tick icons ─── */
function Ticks({ status }) {
  // sending → single grey clock-like tick
  if (!status || status === "sending") {
    return (
      <svg width="14" height="11" viewBox="0 0 14 11" fill="none" style={{ marginLeft: 3, opacity: 0.5, flexShrink: 0 }}>
        <path d="M1 5.5L4.5 9L13 1" stroke="#8696a0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    );
  }
  // sent → single grey tick
  if (status === "sent") {
    return (
      <svg width="14" height="11" viewBox="0 0 14 11" fill="none" style={{ marginLeft: 3, flexShrink: 0 }}>
        <path d="M1 5.5L4.5 9L13 1" stroke="#8696a0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    );
  }
  // delivered → double grey tick
  if (status === "delivered") {
    return (
      <svg width="18" height="11" viewBox="0 0 18 11" fill="none" style={{ marginLeft: 3, flexShrink: 0 }}>
        <path d="M1 5.5L4.5 9L11 1" stroke="#8696a0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M6 5.5L9.5 9L16 1" stroke="#8696a0" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    );
  }
  // read → double blue tick
  return (
    <svg width="18" height="11" viewBox="0 0 18 11" fill="none" style={{ marginLeft: 3, flexShrink: 0 }}>
      <path d="M1 5.5L4.5 9L11 1" stroke="#53bdeb" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M6 5.5L9.5 9L16 1" stroke="#53bdeb" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

/* ─── Typing bubble ─── */
function TypingBubble({ names, c }) {
  if (!names.length) return null;
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 8, padding: "2px 16px 6px" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", maxWidth: "65%" }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: c.teal, marginBottom: 3, paddingLeft: 2 }}>
          {names.join(", ")}
        </div>
        <div style={{ background: c.bubbleOther, borderRadius: "8px 8px 8px 2px", padding: "10px 14px", display: "flex", alignItems: "center", gap: 4, boxShadow: "0 1px 2px rgba(0,0,0,.15)" }}>
          {[0, 1, 2].map(j => (
            <div key={j} style={{ width: 7, height: 7, borderRadius: "50%", background: c.teal, animation: `typeDot 1.3s ease-in-out ${j * 0.18}s infinite` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

/* ═══════════════ MAIN APP ═══════════════ */
export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem("wa-theme") || "dark");
  const [myName, setMyName] = useState("");
  const [tempName, setTempName] = useState("");
  const [showPopup, setShowPopup] = useState(true);
  const [waitingApproval, setWaitingApproval] = useState(false);

  const [message, setMessage] = useState("");
  const [chat, setChat] = useState([]);          // deduplicated locally
  const [users, setUsers] = useState([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [pendingUsers, setPendingUsers] = useState({});

  const [recording, setRecording] = useState(false);
  const [recTime, setRecTime] = useState(0);
  const [playingId, setPlayingId] = useState(null);

  const [showEmoji, setShowEmoji] = useState(false);
  const [typingNames, setTypingNames] = useState([]);   // array of names typing
  const [replyTo, setReplyTo] = useState(null);
  const [imgPreview, setImgPreview] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [notif, setNotif] = useState(null);

  // msgId → "sending"|"sent"|"delivered"|"read"
  const [tickStatus, setTickStatus] = useState({});

  const mediaRef = useRef(null);
  const audioChunks = useRef([]);
  const recTimer = useRef(null);
  const audioRefs = useRef({});
  const cameraRef = useRef(null);
  const socketRef = useRef(null);
  const bottomRef = useRef(null);
  const taRef = useRef(null);
  // per-name typing auto-clear timers
  const typingTimers = useRef({});
  const myTypingTimer = useRef(null);
  // set of msgIds already in chat (dedup)
  const seenIds = useRef(new Set());

  const isDark = theme === "dark";

  const C = {
    dark:  { base:"#0b141a", sidebar:"#111b21", header:"#202c33", bubbleOwn:"#005c4b", bubbleOther:"#202c33", inputBg:"#2a3942", hover:"rgba(255,255,255,.06)", text:"#e9edef", text2:"#8696a0", text3:"#667781", border:"#2a3942", green:"#25d366", teal:"#00a884", popBg:"#1f2c34", overlay:"rgba(0,0,0,.78)", ownNameColor:"#6fcf97", otherNameColor:"#00a884" },
    light: { base:"#f0f2f5", sidebar:"#ffffff", header:"#ffffff",  bubbleOwn:"#d9fdd3", bubbleOther:"#ffffff",  inputBg:"#ffffff",  hover:"rgba(0,0,0,.05)",      text:"#111b21", text2:"#54656f", text3:"#8696a0", border:"#e9edef", green:"#25d366", teal:"#00a884", popBg:"#ffffff", overlay:"rgba(0,0,0,.55)", ownNameColor:"#1a7a44", otherNameColor:"#00a884" },
  };
  const c = C[theme];

  const toast = (msg, ms = 3000) => { setNotif(msg); setTimeout(() => setNotif(null), ms); };

  /* ─── socket setup ─── */
  useEffect(() => {
    const s = io(API, { transports: ["websocket"] });
    socketRef.current = s;

    s.on("message", (data) => {
      const msg = { ...data, timestamp: data.timestamp || Date.now() };
      // deduplicate
      if (msg.msgId && seenIds.current.has(msg.msgId)) return;
      if (msg.msgId) seenIds.current.add(msg.msgId);
      setChat(prev => [...prev, msg]);
      // if received from someone else, emit delivered
      if (msg.name && msg.name !== myName && msg.msgId) {
        s.emit("delivered", { msgId: msg.msgId });
      }
    });

    // typing: server sends the name string
    s.on("typing", (name) => {
      if (!name) return;
      setTypingNames(prev => prev.includes(name) ? prev : [...prev, name]);
      clearTimeout(typingTimers.current[name]);
      typingTimers.current[name] = setTimeout(() => {
        setTypingNames(prev => prev.filter(n => n !== name));
      }, 3500);
    });

    // stopTyping: server sends the name string
    s.on("stopTyping", (name) => {
      if (!name) return;
      clearTimeout(typingTimers.current[name]);
      delete typingTimers.current[name];
      setTypingNames(prev => prev.filter(n => n !== name));
    });

    s.on("system", (msg) => {
      setChat(prev => [...prev, { _sys: true, message: msg, timestamp: Date.now() }]);
    });

    s.on("users", setUsers);
    s.on("isAdmin", () => { setIsAdmin(true); setShowPopup(false); setWaitingApproval(false); });
    s.on("pendingUsers", (p) => { setPendingUsers(p); if (Object.keys(p).length) toast("New join request!"); });
    s.on("approved", () => { setShowPopup(false); setWaitingApproval(false); });

    // tick events
    s.on("msgSent", ({ msgId }) => {
      setTickStatus(prev => ({ ...prev, [msgId]: prev[msgId] === "delivered" || prev[msgId] === "read" ? prev[msgId] : "sent" }));
    });
    s.on("msgDelivered", ({ msgId }) => {
      setTickStatus(prev => ({ ...prev, [msgId]: prev[msgId] === "read" ? "read" : "delivered" }));
    });
    s.on("msgRead", ({ msgId }) => {
      setTickStatus(prev => ({ ...prev, [msgId]: "read" }));
    });

    return () => {
      s.disconnect();
      Object.values(typingTimers.current).forEach(clearTimeout);
    };
  }, []);

  // re-emit read when we see messages from others
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    chat.forEach(m => {
      if (m.name && m.name !== myName && m.msgId) {
        socketRef.current?.emit("read", { msgId: m.msgId });
      }
    });
  }, [chat]);

  /* ─── join ─── */
  const handleJoin = () => {
    const n = tempName.trim();
    if (!n) return;
    setMyName(n);
    socketRef.current.emit("join", n);
    setWaitingApproval(true);
  };

  /* ─── send message ─── */
  const sendMessage = useCallback(() => {
    if (!message.trim()) return;
    const msgId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const msg = { name: myName, message, replyTo: replyTo || null, timestamp: Date.now(), msgId };
    // optimistic local add
    seenIds.current.add(msgId);
    setChat(prev => [...prev, msg]);
    setTickStatus(prev => ({ ...prev, [msgId]: "sending" }));
    socketRef.current.emit("sendMessage", msg);
    setMessage(""); setReplyTo(null);
    if (taRef.current) taRef.current.style.height = "auto";
    clearTimeout(myTypingTimer.current);
    socketRef.current.emit("stopTyping", myName);
  }, [message, myName, replyTo]);

  const handleKeyDown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } };

  /* ─── file send ─── */
  const sendFile = async (file) => {
    if (!file) return;
    toast("Uploading…");
    const fd = new FormData(); fd.append("file", file);
    try {
      const res = await fetch(`${API}/upload`, { method: "POST", body: fd });
      const data = await res.json();
      let type = "file";
      if (file.type.startsWith("image")) type = "image";
      else if (file.type.startsWith("video")) type = "video";
      else if (file.type.startsWith("audio")) type = "audio";
      const msgId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const msg = { name: myName, file: data.fileUrl, fileName: file.name, fileSize: file.size, type, timestamp: Date.now(), msgId };
      seenIds.current.add(msgId);
      setChat(prev => [...prev, msg]);
      setTickStatus(prev => ({ ...prev, [msgId]: "sending" }));
      socketRef.current.emit("sendMessage", msg);
    } catch { toast("Upload failed"); }
  };

  /* ─── recording ─── */
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRef.current = new MediaRecorder(stream);
      mediaRef.current.ondataavailable = e => audioChunks.current.push(e.data);
      mediaRef.current.onstop = () => {
        const blob = new Blob(audioChunks.current, { type: "audio/webm" });
        audioChunks.current = [];
        clearInterval(recTimer.current); setRecTime(0);
        sendFile(new File([blob], "voice.webm", { type: "audio/webm" }));
      };
      mediaRef.current.start(); setRecording(true);
      recTimer.current = setInterval(() => setRecTime(t => t + 1), 1000);
    } catch { toast("Mic permission denied"); }
  };
  const stopRecording = () => { mediaRef.current?.stop(); setRecording(false); };
  const cancelRecording = () => {
    if (mediaRef.current?.state === "recording") {
      mediaRef.current.ondataavailable = null; mediaRef.current.onstop = null; mediaRef.current.stop();
    }
    audioChunks.current = []; clearInterval(recTimer.current); setRecTime(0); setRecording(false);
  };

  /* ─── typing handler ─── */
  const handleTyping = (e) => {
    setMessage(e.target.value);
    socketRef.current.emit("typing", myName);
    clearTimeout(myTypingTimer.current);
    myTypingTimer.current = setTimeout(() => socketRef.current.emit("stopTyping", myName), 1500);
    e.target.style.height = "auto";
    e.target.style.height = Math.min(e.target.scrollHeight, 130) + "px";
  };

  /* ─── leave ─── */
  const handleLeave = () => {
    socketRef.current.disconnect();
    setChat([]); setUsers([]); setPendingUsers({}); setIsAdmin(false);
    setShowPopup(true); setWaitingApproval(false); setMyName(""); setTempName("");
    setTypingNames([]); seenIds.current = new Set();
  };

  /* ─── toggle theme ─── */
  const toggleTheme = () => { const n = isDark ? "light" : "dark"; setTheme(n); localStorage.setItem("wa-theme", n); };

  /* ─── derived ─── */
  const typingOthers = typingNames.filter(n => n !== myName);
  const displayList = groupByDate(
    searchQuery ? chat.filter(m => m.message?.toLowerCase().includes(searchQuery.toLowerCase())) : chat
  );

  /* ─── icon button ─── */
  const IBtn = ({ onClick, title, children, style: sx = {} }) => (
    <button onClick={onClick} title={title}
      style={{ background: "none", border: "none", color: c.text2, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 8, borderRadius: "50%", transition: "background .15s, color .15s", flexShrink: 0, ...sx }}
      onMouseEnter={e => { e.currentTarget.style.background = c.hover; e.currentTarget.style.color = c.text; }}
      onMouseLeave={e => { e.currentTarget.style.background = "none"; e.currentTarget.style.color = c.text2; }}>
      {children}
    </button>
  );

  const SendBtn = ({ onClick }) => (
    <button onClick={onClick} style={{ width: 46, height: 46, background: c.teal, border: "none", borderRadius: "50%", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
      onMouseEnter={e => e.currentTarget.style.background = "#128C7E"}
      onMouseLeave={e => e.currentTarget.style.background = c.teal}>
      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
    </button>
  );

  /* ─── WhatsApp logo SVG ─── */
  const WaLogo = ({ size = 38 }) => (
    <svg viewBox="0 0 56 56" fill="none" width={size} height={size} style={{ flexShrink: 0 }}>
      <circle cx="28" cy="28" r="28" fill="#25D366"/>
      <path d="M28 12C19.163 12 12 19.163 12 28c0 2.837.74 5.508 2.04 7.826L12 44l8.417-2.007A15.93 15.93 0 0028 44c8.837 0 16-7.163 16-16S36.837 12 28 12z" fill="#fff"/>
      <path d="M22 21.5c-.5-1.1-1.3-1.1-1.9-1.1-.5 0-1 0-1.5.3-.6.3-2.1 2-2.1 4.9 0 2.9 2.1 5.7 2.4 6.1.3.4 4.1 6.5 10.1 8.8 5 2 6 1.6 7.1 1.5 1-.1 3.3-1.3 3.8-2.6.4-1.3.4-2.4.3-2.6-.1-.2-.5-.4-1.1-.7-.6-.3-3.3-1.6-3.8-1.8-.5-.2-.9-.3-1.2.3-.4.6-1.4 1.8-1.7 2.1-.3.4-.7.4-1.3.1-.6-.3-2.6-1-5-3-1.8-1.6-3.1-3.6-3.4-4.2-.3-.6 0-1 .2-1.3.3-.3.6-.7.9-1 .3-.3.4-.6.6-1 .2-.4.1-.7-.1-1.1-.2-.3-1.2-2.9-1.7-4z" fill="#25D366"/>
    </svg>
  );

  /* ═══════════ RENDER ═══════════ */
  return (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: c.base, fontFamily: "'Plus Jakarta Sans',-apple-system,sans-serif", color: c.text, overflow: "hidden" }}>
      <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet"/>
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0}
        html,body,#root{height:100%;height:100dvh}
        ::-webkit-scrollbar{width:4px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background:${c.border};border-radius:2px}
        @keyframes popIn{from{opacity:0;transform:scale(.88) translateY(20px)}to{opacity:1;transform:scale(1) translateY(0)}}
        @keyframes msgIn{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes typeDot{0%,60%,100%{transform:translateY(0);opacity:.4}30%{transform:translateY(-5px);opacity:1}}
        @keyframes blink{0%,100%{opacity:1}50%{opacity:.2}}
        @keyframes recPulse{from{transform:scaleY(.25)}to{transform:scaleY(1)}}
        @keyframes toastIn{from{opacity:0;transform:translateX(-50%) translateY(-14px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}
        @keyframes sideIn{from{transform:translateX(-100%)}to{transform:translateX(0)}}
        .wa-ta{background:transparent;border:none;width:100%;font-family:inherit;font-size:15px;line-height:1.5;color:${c.text};max-height:130px;outline:none;resize:none;overflow-y:auto}
        .wa-ta::placeholder{color:${c.text3}}
        .pop-input{width:100%;background:${isDark?"#2a3942":"#f0f2f5"};border:1.5px solid transparent;border-radius:10px;padding:12px 16px;color:${c.text};font-family:inherit;font-size:15px;transition:border-color .2s;outline:none}
        .pop-input:focus{border-color:${c.teal}}
        .pop-input::placeholder{color:${c.text3}}
        .srch{background:${isDark?"#2a3942":"#f0f2f5"};border:none;border-radius:8px;padding:8px 12px;color:${c.text};font-family:inherit;font-size:14px;width:100%;outline:none}
        .srch::placeholder{color:${c.text3}}
        .appr{background:${c.teal};border:none;border-radius:6px;color:#fff;font-size:12px;font-weight:600;padding:5px 10px;cursor:pointer;font-family:inherit;white-space:nowrap}
        .appr:hover{opacity:.85}
        .bwrap{position:relative}
        .rply-btn{position:absolute;top:50%;transform:translateY(-50%);width:26px;height:26px;background:${c.header};border:none;border-radius:50%;color:${c.text2};cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:0;transition:opacity .15s;pointer-events:none;z-index:2}
        .bwrap:hover .rply-btn{opacity:1;pointer-events:auto}
        /* mobile sidebar overlay */
        @media(max-width:600px){
          .sidebar-wrap{position:fixed!important;top:0;left:0;bottom:0;z-index:300;box-shadow:4px 0 24px rgba(0,0,0,.4)}
          .sidebar-overlay{display:block!important}
        }
      `}</style>

      {/* ── Toast ── */}
      {notif && (
        <div style={{ position: "fixed", top: 14, left: "50%", transform: "translateX(-50%)", background: isDark ? "#2a3942" : "#1f2c34", color: "#fff", padding: "8px 20px", borderRadius: 20, fontSize: 13, fontWeight: 500, zIndex: 9999, boxShadow: "0 4px 20px rgba(0,0,0,.4)", animation: "toastIn .2s ease", whiteSpace: "nowrap" }}>
          {notif}
        </div>
      )}

      {/* ── Join Popup ── */}
      {showPopup && (
        <div style={{ position: "fixed", inset: 0, background: c.overlay, backdropFilter: "blur(14px)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 16 }}>
          <div style={{ background: c.popBg, borderRadius: 20, padding: "36px 28px", width: "100%", maxWidth: 360, display: "flex", flexDirection: "column", alignItems: "center", gap: 16, boxShadow: "0 28px 80px rgba(0,0,0,.6)", border: `1px solid ${c.border}`, animation: "popIn .3s cubic-bezier(.175,.885,.32,1.275)" }}>
            <WaLogo size={56}/>
            <div style={{ fontSize: 22, fontWeight: 700, color: c.text }}>Aditya's Chat</div>
            <div style={{ fontSize: 13, color: c.text2, textAlign: "center" }}>Enter your name to join</div>
            <input className="pop-input" value={tempName} onChange={e => setTempName(e.target.value)} onKeyDown={e => e.key === "Enter" && handleJoin()} placeholder="Your name…" autoFocus/>
            <button onClick={handleJoin} disabled={!tempName.trim()} style={{ width: "100%", background: c.teal, color: "#fff", border: "none", borderRadius: 10, padding: 13, fontSize: 15, fontWeight: 600, fontFamily: "inherit", cursor: tempName.trim() ? "pointer" : "not-allowed", opacity: tempName.trim() ? 1 : .5 }}>
              Join Chat
            </button>
            {waitingApproval && (
              <div style={{ display: "flex", alignItems: "center", gap: 10, color: c.text2, fontSize: 13 }}>
                <div style={{ width: 18, height: 18, border: `2.5px solid ${c.border}`, borderTopColor: c.teal, borderRadius: "50%", animation: "spin .8s linear infinite" }}/>
                Waiting for admin approval…
              </div>
            )}
            <button onClick={toggleTheme} style={{ background: "none", border: `1px solid ${c.border}`, borderRadius: 8, padding: "6px 14px", color: c.text2, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
              {isDark ? "🌙 Dark" : "☀️ Light"}
            </button>
          </div>
        </div>
      )}

      {/* ── Image Preview ── */}
      {imgPreview && (
        <div onClick={() => setImgPreview(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.94)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 900, cursor: "zoom-out" }}>
          <img src={imgPreview} alt="" onClick={e => e.stopPropagation()} style={{ maxWidth: "90vw", maxHeight: "90dvh", borderRadius: 8, objectFit: "contain" }}/>
          <button onClick={() => setImgPreview(null)} style={{ position: "absolute", top: 16, right: 20, background: "rgba(255,255,255,.12)", border: "none", borderRadius: "50%", width: 38, height: 38, color: "#fff", fontSize: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>✕</button>
        </div>
      )}

      {/* ─────── App body ─────── */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden", position: "relative" }}>

        {/* Mobile overlay dim */}
        {sidebarOpen && (
          <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} style={{ display: "none", position: "fixed", inset: 0, background: "rgba(0,0,0,.5)", zIndex: 299 }}/>
        )}

        {/* ══ SIDEBAR ══ */}
        <div className="sidebar-wrap" style={{
          width: sidebarOpen ? 300 : 0,
          minWidth: 0,
          background: c.sidebar,
          borderRight: sidebarOpen ? `1px solid ${c.border}` : "none",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          transition: "width .25s cubic-bezier(.4,0,.2,1)",
          flexShrink: 0,
        }}>
          {/* inner fixed-width wrapper so content doesn't squish during animation */}
          <div style={{ width: 300, display: "flex", flexDirection: "column", height: "100%" }}>

            {/* Sidebar header */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 14px", background: isDark ? "#202c33" : "#f0f2f5", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                <Avatar name={myName || "?"} size={40}/>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, color: c.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{myName || "You"}</div>
                  <div style={{ fontSize: 11, color: c.teal }}>{isAdmin ? "👑 Admin" : "Member"}</div>
                </div>
              </div>
              <IBtn onClick={() => setSidebarOpen(false)} title="Close">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19 11H7.83l4.88-4.88c.39-.39.39-1.03 0-1.42-.39-.39-1.02-.39-1.41 0l-6.59 6.59c-.39.39-.39 1.02 0 1.41l6.59 6.59c.39.39 1.02.39 1.41 0 .39-.39.39-1.02 0-1.41L7.83 13H19c.55 0 1-.45 1-1s-.45-1-1-1z"/></svg>
              </IBtn>
            </div>

            {/* Theme toggle */}
            <div style={{ padding: "10px 12px", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
              <button onClick={toggleTheme} style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", background: c.hover, border: `1px solid ${c.border}`, borderRadius: 10, padding: "9px 12px", color: c.text, fontSize: 14, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" }}>
                <span style={{ fontSize: 17 }}>{isDark ? "🌙" : "☀️"}</span>
                {isDark ? "Dark Mode" : "Light Mode"}
                <div style={{ marginLeft: "auto", width: 36, height: 19, background: isDark ? c.teal : c.border, borderRadius: 10, position: "relative", transition: "background .2s" }}>
                  <div style={{ position: "absolute", top: 2, left: isDark ? 19 : 2, width: 15, height: 15, background: "#fff", borderRadius: "50%", transition: "left .2s", boxShadow: "0 1px 3px rgba(0,0,0,.3)" }}/>
                </div>
              </button>
            </div>

            {/* Members */}
            <div style={{ padding: "6px 0", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "6px 16px 8px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".8px", color: c.text2 }}>
                <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>
                Members · {users.length}
              </div>
              <div style={{ maxHeight: 220, overflowY: "auto", padding: "0 6px" }}>
                {users.map((u, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 10px", borderRadius: 9 }}
                    onMouseEnter={e => e.currentTarget.style.background = c.hover}
                    onMouseLeave={e => e.currentTarget.style.background = "none"}>
                    <Avatar name={u} size={34}/>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, color: c.text, fontWeight: u === myName ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{u}{u === myName ? " (You)" : ""}</div>
                      {u === myName && isAdmin && <div style={{ fontSize: 10, color: c.teal, fontWeight: 700 }}>ADMIN</div>}
                    </div>
                    <div style={{ width: 8, height: 8, background: c.green, borderRadius: "50%", flexShrink: 0 }}/>
                  </div>
                ))}
              </div>
            </div>

            {/* Pending (admin only) */}
            {isAdmin && Object.keys(pendingUsers).length > 0 && (
              <div style={{ padding: "6px 0", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
                <div style={{ padding: "6px 16px 8px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".8px", color: "#f59e0b" }}>
                  ⏳ Pending · {Object.keys(pendingUsers).length}
                </div>
                {Object.entries(pendingUsers).map(([id, uname]) => (
                  <div key={id} style={{ display: "flex", alignItems: "center", gap: 9, padding: "7px 14px" }}>
                    <Avatar name={uname} size={32}/>
                    <span style={{ flex: 1, fontSize: 14, color: c.text, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{uname}</span>
                    <button className="appr" onClick={() => socketRef.current.emit("approveUser", id)}>✓</button>
                  </div>
                ))}
              </div>
            )}

            {/* Spacer + Leave */}
            <div style={{ marginTop: "auto", padding: 12, flexShrink: 0 }}>
              <button onClick={handleLeave} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", background: isDark ? "#2a1a1a" : "#fff0f0", border: `1px solid ${isDark ? "#5c2020" : "#fca5a5"}`, borderRadius: 10, color: "#ef4444", fontFamily: "inherit", fontSize: 14, fontWeight: 600, padding: 11, cursor: "pointer" }}>
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z"/></svg>
                Leave Chat
              </button>
            </div>
          </div>
        </div>

        {/* ══ MAIN CHAT ══ */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", background: c.base, minWidth: 0, overflow: "hidden" }}>

          {/* Header */}
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "0 10px 0 4px", background: c.header, borderBottom: `1px solid ${c.border}`, height: 60, flexShrink: 0, zIndex: 10 }}>
            <IBtn onClick={() => setSidebarOpen(v => !v)} title="Menu">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z"/></svg>
            </IBtn>
            <WaLogo size={36}/>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 600, color: c.text, lineHeight: 1.2 }}>Aditya's Chat</div>
              <div style={{ fontSize: 12, color: typingOthers.length ? c.teal : c.text2, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", transition: "color .2s" }}>
                {typingOthers.length
                  ? `${typingOthers.slice(0, 2).join(", ")}${typingOthers.length > 2 ? ` +${typingOthers.length - 2}` : ""} typing…`
                  : `${users.length} member${users.length !== 1 ? "s" : ""}`}
              </div>
            </div>
            <IBtn onClick={() => { setShowSearch(v => !v); setSearchQuery(""); }} title="Search">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
            </IBtn>
            <IBtn onClick={toggleTheme} title="Toggle theme">
              {isDark
                ? <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M6.76 4.84l-1.8-1.79-1.41 1.41 1.79 1.79 1.42-1.41zM4 10.5H1v2h3v-2zm9-9.95h-2V3.5h2V.55zm7.45 3.91l-1.41-1.41-1.79 1.79 1.41 1.41 1.79-1.79zm-3.21 13.7l1.79 1.8 1.41-1.41-1.8-1.79-1.4 1.4zM20 10.5v2h3v-2h-3zm-8-5c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6-2.69-6-6-6zm-1 16.95h2V19.5h-2v2.95zm-7.45-3.91l1.41 1.41 1.79-1.8-1.41-1.41-1.79 1.8z"/></svg>
                : <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 3a9 9 0 100 18A9 9 0 0012 3zm0 16a7 7 0 110-14 7 7 0 010 14zm0-11.5a4.5 4.5 0 000 9V7.5z"/></svg>
              }
            </IBtn>
          </div>

          {/* Search bar */}
          {showSearch && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px", background: c.header, borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
              <svg viewBox="0 0 24 24" width="17" height="17" fill={c.text2}><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>
              <input className="srch" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search messages…" autoFocus/>
              {searchQuery && <button onClick={() => setSearchQuery("")} style={{ background: "none", border: "none", color: c.text2, cursor: "pointer", fontSize: 15 }}>✕</button>}
            </div>
          )}

          {/* Messages area */}
          <div style={{ flex: 1, overflowY: "auto", padding: "10px 0", background: isDark ? "#0b141a" : "#ffffff" }} onClick={() => setShowEmoji(false)}>
            {displayList.map((item, idx) => {
              /* date separator */
              if (item._date) return (
                <div key={`d${idx}`} style={{ display: "flex", justifyContent: "center", padding: "10px 16px" }}>
                  <span style={{ background: isDark ? "rgba(11,20,26,.9)" : "rgba(255,255,255,.9)", color: c.text2, fontSize: 12, fontWeight: 500, padding: "4px 13px", borderRadius: 8, border: `1px solid ${c.border}`, backdropFilter: "blur(4px)" }}>{item.label}</span>
                </div>
              );

              /* system message */
              if (item._sys) return (
                <div key={idx} style={{ display: "flex", justifyContent: "center", padding: "3px 16px 5px" }}>
                  <span style={{ background: isDark ? "rgba(0,168,132,.1)" : "rgba(0,168,132,.1)", color: c.teal, fontSize: 12, padding: "4px 13px", borderRadius: 8, textAlign: "center", maxWidth: "80%" }}>{item.message}</span>
                </div>
              );

              const isOwn = item.name === myName;
              const status = isOwn ? (tickStatus[item.msgId] || "sending") : null;
              const highlighted = searchQuery && item.message?.toLowerCase().includes(searchQuery.toLowerCase());

              return (
                <div key={item.msgId || idx} style={{ display: "flex", alignItems: "flex-end", gap: 7, padding: "2px 12px", flexDirection: isOwn ? "row-reverse" : "row", background: highlighted ? (isDark ? "rgba(255,255,100,.05)" : "rgba(255,220,0,.12)") : "transparent", animation: "msgIn .17s ease" }}>
                  {!isOwn && <Avatar name={item.name} size={28}/>}

                  <div style={{ display: "flex", flexDirection: "column", maxWidth: "70%", alignItems: isOwn ? "flex-end" : "flex-start" }}>
                    <div style={{ fontSize: 11, fontWeight: 600, color: isOwn ? c.ownNameColor : c.otherNameColor, marginBottom: 2, paddingLeft: isOwn ? 0 : 2, paddingRight: isOwn ? 2 : 0 }}>
                      {item.name}
                    </div>

                    <div className="bwrap">
                      <div style={{ background: isOwn ? c.bubbleOwn : c.bubbleOther, borderRadius: isOwn ? "8px 8px 2px 8px" : "8px 8px 8px 2px", padding: "7px 10px 5px", wordBreak: "break-word", minWidth: 70, boxShadow: isDark ? "0 1px 1px rgba(0,0,0,.35)" : "0 1px 2px rgba(0,0,0,.1)" }}>

                        {/* Reply preview */}
                        {item.replyTo && (
                          <div style={{ background: "rgba(0,0,0,.15)", borderLeft: `3px solid ${c.teal}`, borderRadius: 4, padding: "4px 8px", marginBottom: 5 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: c.teal, marginBottom: 1 }}>{item.replyTo.name}</div>
                            <div style={{ fontSize: 12, color: c.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {item.replyTo.message || (item.replyTo.type === "image" ? "📷 Photo" : item.replyTo.type === "audio" ? "🎤 Voice" : "📎 File")}
                            </div>
                          </div>
                        )}

                        {item.message && <p style={{ fontSize: 14.5, lineHeight: 1.5, color: c.text, whiteSpace: "pre-wrap" }}>{item.message}</p>}

                        {item.type === "image" && <img src={item.file} alt="" onClick={() => setImgPreview(item.file)} style={{ display: "block", maxWidth: "min(260px, 60vw)", maxHeight: 260, borderRadius: 6, objectFit: "cover", cursor: "zoom-in", marginTop: item.message ? 5 : 0 }}/>}

                        {item.type === "video" && <video src={item.file} controls style={{ display: "block", maxWidth: "min(260px, 60vw)", borderRadius: 6, marginTop: item.message ? 5 : 0 }}/>}

                        {item.type === "audio" && (
                          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 160 }}>
                            <Avatar name={item.name} size={32}/>
                            <button onClick={() => {
                              const a = audioRefs.current[idx];
                              if (!a) return;
                              if (playingId !== null && playingId !== idx) audioRefs.current[playingId]?.pause();
                              if (playingId === idx) { a.pause(); setPlayingId(null); } else { a.play().catch(() => {}); setPlayingId(idx); }
                            }} style={{ width: 32, height: 32, background: c.teal, border: "none", borderRadius: "50%", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                              {playingId === idx
                                ? <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
                                : <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>}
                            </button>
                            <div style={{ display: "flex", alignItems: "center", gap: 2, flex: 1 }}>
                              {[...Array(14)].map((_, j) => (
                                <div key={j} style={{ width: 3, borderRadius: 2, background: playingId === idx ? c.teal : c.text2, height: `${7 + Math.sin(j * .9) * 5}px`, animation: playingId === idx ? `recPulse ${.35 + j * .05}s ease-in-out infinite alternate` : "none" }}/>
                              ))}
                            </div>
                            <audio ref={el => (audioRefs.current[idx] = el)} src={item.file} onEnded={() => setPlayingId(null)}/>
                          </div>
                        )}

                        {item.type === "file" && (
                          <a href={`${API}/download/${item.file?.split("/").pop()}`} target="_blank" rel="noreferrer" style={{ display: "flex", alignItems: "center", gap: 9, textDecoration: "none", color: "inherit", padding: "5px 2px" }}>
                            <div style={{ width: 38, height: 38, background: isDark ? "rgba(0,168,132,.15)" : "#e8f5f1", borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", color: c.teal, flexShrink: 0 }}>
                              <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11z"/></svg>
                            </div>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 500, color: c.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.fileName || "File"}</div>
                              <div style={{ fontSize: 11, color: c.text2 }}>{fmtSize(item.fileSize)}</div>
                            </div>
                            <svg viewBox="0 0 24 24" width="15" height="15" fill={c.teal}><path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z"/></svg>
                          </a>
                        )}

                        {/* Time + Ticks */}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 1, marginTop: 3 }}>
                          <span style={{ fontSize: 11, color: isDark ? "#667781" : "#8696a0" }}>{formatTime(item.timestamp)}</span>
                          {isOwn && <Ticks status={status}/>}
                        </div>
                      </div>

                      {/* Hover reply button */}
                      <button className="rply-btn" style={{ [isOwn ? "left" : "right"]: -30 }} onClick={e => { e.stopPropagation(); setReplyTo(item); }} title="Reply">
                        <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/></svg>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Typing bubble — shown inside messages area */}
            <TypingBubble names={typingOthers} c={c}/>

            <div ref={bottomRef}/>
          </div>

          {/* Reply bar */}
          {replyTo && (
            <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 14px", background: c.header, borderTop: `1px solid ${c.border}`, flexShrink: 0 }}>
              <div style={{ width: 3, height: 36, background: c.teal, borderRadius: 2, flexShrink: 0 }}/>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: c.teal }}>{replyTo.name}</div>
                <div style={{ fontSize: 12, color: c.text2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {replyTo.message || (replyTo.type === "image" ? "📷 Photo" : replyTo.type === "audio" ? "🎤 Voice" : "📎 File")}
                </div>
              </div>
              <IBtn onClick={() => setReplyTo(null)}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>
              </IBtn>
            </div>
          )}

          {/* Emoji picker */}
          {showEmoji && (
            <div onClick={e => e.stopPropagation()} style={{ position: "absolute", bottom: 70, left: 8, zIndex: 50, borderRadius: 12, overflow: "hidden", boxShadow: "0 8px 32px rgba(0,0,0,.5)" }}>
              <EmojiPicker onEmojiClick={d => setMessage(p => p + d.emoji)} theme={isDark ? "dark" : "light"} height={320}/>
            </div>
          )}

          {/* Input bar */}
          <div style={{ display: "flex", alignItems: "flex-end", gap: 6, padding: "7px 10px", background: c.header, borderTop: `1px solid ${c.border}`, flexShrink: 0 }}>
            {recording ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8, flex: 1 }}>
                <button onClick={cancelRecording} style={{ background: "none", border: "none", color: "#ef4444", fontSize: 18, cursor: "pointer", padding: "4px 6px", flexShrink: 0 }}>✕</button>
                <div style={{ width: 9, height: 9, background: "#ef4444", borderRadius: "50%", animation: "blink .8s ease-in-out infinite", flexShrink: 0 }}/>
                <span style={{ fontSize: 14, fontWeight: 600, color: "#ef4444", minWidth: 38, fontVariantNumeric: "tabular-nums" }}>{fmtRecTime(recTime)}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 2, flex: 1 }}>
                  {[...Array(18)].map((_, j) => (
                    <div key={j} style={{ width: 3, borderRadius: 2, background: c.teal, animation: `recPulse ${.28 + j * .04}s ease-in-out ${j % 2 === 0 ? "0s" : ".14s"} infinite alternate`, height: j % 2 === 0 ? "12px" : "20px" }}/>
                  ))}
                </div>
                <SendBtn onClick={stopRecording}/>
              </div>
            ) : (
              <>
                <IBtn onClick={e => { e.stopPropagation(); setShowEmoji(v => !v); }} title="Emoji">
                  <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor"><path d="M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z"/></svg>
                </IBtn>
                <label style={{ color: c.text2, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 7, borderRadius: "50%", flexShrink: 0 }} title="Attach"
                  onMouseEnter={e => e.currentTarget.style.background = c.hover}
                  onMouseLeave={e => e.currentTarget.style.background = "none"}>
                  <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor"><path d="M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z"/></svg>
                  <input type="file" style={{ display: "none" }} onChange={e => sendFile(e.target.files[0])}/>
                </label>
                <IBtn onClick={() => cameraRef.current?.click()} title="Camera">
                  <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor"><path d="M12 15.2A3.2 3.2 0 0015.2 12 3.2 3.2 0 0012 8.8 3.2 3.2 0 008.8 12 3.2 3.2 0 0012 15.2zm-1-11l-1.83 2H5c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-4.17L13 4.2H11zm1 14.3c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z"/></svg>
                </IBtn>
                <input type="file" accept="image/*,video/*" capture="environment" ref={cameraRef} style={{ display: "none" }} onChange={e => sendFile(e.target.files[0])}/>
                <div style={{ flex: 1, background: c.inputBg, borderRadius: 22, padding: "8px 14px", display: "flex", alignItems: "center", border: `1px solid ${c.border}`, minWidth: 0 }}>
                  <textarea ref={taRef} value={message} onChange={handleTyping} onKeyDown={handleKeyDown} placeholder="Message" rows={1} className="wa-ta"/>
                </div>
                {message.trim()
                  ? <SendBtn onClick={sendMessage}/>
                  : <button onClick={startRecording} style={{ width: 46, height: 46, background: c.teal, border: "none", borderRadius: "50%", color: "#fff", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5zm6 6c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/></svg>
                    </button>
                }
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}