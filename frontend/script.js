const SERVER_URL = "http://localhost:3000";
const $ = (id) => document.getElementById(id);

let token = localStorage.getItem("token");
let me = JSON.parse(localStorage.getItem("user"));
let socket;
let currentRoom;
let typingTimer;
const messages = new Map();
const userNames = new Map();

const showNotice = (text) => {
  $("notice").textContent = text;
  $("notice").hidden = false;
  setTimeout(() => { $("notice").hidden = true; }, 4000);
};

const logout = () => {
  localStorage.clear();
  location.reload();
};

const api = async (path, method = "GET", body) => {
  const response = await fetch(SERVER_URL + path, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (response.status === 401) logout();
  if (!response.ok) throw new Error(data.message || data.error);
  return data;
};

const onSubmit = (formId, action) => {
  $(formId).addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    try {
      await action(Object.fromEntries(new FormData(form)));
      form.reset();
    } catch (error) {
      showNotice(error.message);
    }
  });
};

// ===== Login and register =====
const login = async ({ email, password }) => {
  const data = await api("/api/auth/login", "POST", { email, password });
  token = data.token;
  me = data.user;
  localStorage.setItem("token", token);
  localStorage.setItem("user", JSON.stringify(me));
  startChat();
};

onSubmit("login-form", login);
onSubmit("register-form", async (values) => {
  await api("/api/auth/register", "POST", values);
  await login(values);
});
$("logout").addEventListener("click", logout);

// ===== Rooms =====
const loadRooms = async () => {
  const rooms = await api("/api/rooms");
  $("rooms-list").replaceChildren(...rooms.map((room) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = room.isPrivate ? `${room.name} (private)` : room.name;
    button.classList.toggle("active", room._id === currentRoom?._id);
    button.addEventListener("click", () => openRoom(room));
    const item = document.createElement("li");
    item.append(button);
    return item;
  }));
};

const joinRoom = () => {
  messages.clear();
  socket.emit("join-room", { roomId: currentRoom._id });
};

const openRoom = async (room) => {
  currentRoom = room;
  $("no-room").hidden = false;
  $("room-view").hidden = true;
  joinRoom();
  await loadRooms();
};

onSubmit("room-form", async (values) => {
  const room = await api("/api/rooms", "POST", {
    name: values.name,
    description: values.description,
    isPrivate: values.isPrivate === "on",
  });
  await openRoom(room);
});

// ===== Messages =====
const renderMessages = () => {
  $("messages-list").replaceChildren(...[...messages.values()].map((message) => {
    const name = document.createElement("strong");
    name.textContent = message.user?.displayName || message.user?.username;
    const text = document.createElement("p");
    text.textContent = message.text;
    text.dir = "auto";
    const time = document.createElement("time");
    time.textContent = new Date(message.createdAt).toLocaleTimeString();
    const item = document.createElement("li");
    item.classList.toggle("mine", message.user?._id === me._id);
    item.append(name, text, time);
    return item;
  }));
  $("messages-list").scrollTop = $("messages-list").scrollHeight;
};

const loadMessages = async (roomId) => {
  const history = await api(`/api/rooms/${roomId}/messages`);
  if (roomId !== currentRoom._id) return;
  const live = [...messages.values()];
  messages.clear();
  [...history.reverse(), ...live].forEach((m) => messages.set(m._id, m));
  renderMessages();
};

const stopTyping = () => {
  clearTimeout(typingTimer);
  typingTimer = null;
  socket.emit("typing-stop", { roomId: currentRoom._id });
};

onSubmit("message-form", async ({ text }) => {
  if (!socket.connected) throw new Error("No connection to the server");
  socket.emit("send-message", { roomId: currentRoom._id, text });
  stopTyping();
});

$("message-form").addEventListener("input", () => {
  if (!typingTimer) socket.emit("typing-start", { roomId: currentRoom._id });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 1500);
});

// ===== Socket.io =====
const connectSocket = () => {
  socket = io(SERVER_URL, { query: { token } });

  socket.on("connect", () => { if (currentRoom) joinRoom(); });
  socket.on("user-online", ({ userId, username }) => {
    userNames.set(userId, username);
    if (userId !== me._id) $("online-status").textContent = `${username} is online`;
  });
  socket.on("user-offline", ({ userId }) => {
    if (userNames.has(userId)) $("online-status").textContent = `${userNames.get(userId)} went offline`;
  });
  socket.on("joined-room", ({ roomId }) => {
    if (roomId !== currentRoom._id) return;
    $("room-name").textContent = currentRoom.name;
    $("typing").textContent = "";
    $("no-room").hidden = true;
    $("room-view").hidden = false;
    loadMessages(roomId).catch((error) => showNotice(error.message));
  });
  socket.on("new-message", (message) => {
    if (message.room !== currentRoom._id) return;
    messages.set(message._id, message);
    renderMessages();
  });
  socket.on("user-typing", ({ roomId, username }) => {
    if (roomId === currentRoom._id) $("typing").textContent = `${username} is typing...`;
  });
  socket.on("user-stop-typing", ({ roomId }) => {
    if (roomId === currentRoom._id) $("typing").textContent = "";
  });
  socket.on("error", showNotice);
  socket.on("connect_error", (error) => {
    if (error.message === "unauthorized") logout();
    else showNotice("Cannot reach the server");
  });
};

// ===== Start =====
const startChat = () => {
  $("auth-page").hidden = true;
  $("chat-page").hidden = false;
  $("my-name").textContent = me.username;
  connectSocket();
  loadRooms().catch((error) => showNotice(error.message));
};

if (token) startChat();
