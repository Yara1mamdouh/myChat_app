require('dotenv').config();
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const User = require('./models/User');
const Room = require('./models/Room');
const Message = require('./models/Message');
const authRoutes = require('./routes/auth');
const roomRoutes = require('./routes/rooms');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;

mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('Connected to MongoDB'))
  .catch((err) => console.error('MongoDB connection error:', err));

app.use(cors());
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomRoutes);
app.get('/', (req, res) => res.send('Hello World!'));
app.get('/health', (req, res) => res.status(200).json({ status: 'ok' }));
app.set('io', io);

const onlineUsers = new Set();

// check the token before the connection is accepted
io.use(async (socket, next) => {
  try {
    const decoded = jwt.verify(socket.handshake.query.token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.userId);
    if (!user) return next(new Error('unauthorized'));
    socket.data.userId = user._id.toString();
    socket.data.user = user;
    next();
  } catch (error) {
    next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  const { userId, user } = socket.data;
  onlineUsers.add(userId);
  io.emit('user-online', { userId, username: user.username });

  socket.on('join-room', async (data) => {
    const roomId = data?.roomId;
    if (!roomId) return socket.emit('error', 'Room ID is required to join a room');
    try {
      const room = await Room.findById(roomId);
      if (!room) return socket.emit('error', 'Room not found');
      if (room.isPrivate && !room.members.some((m) => m.toString() === userId)) {
        return socket.emit('error', 'Access denied: You are not a member of this private room');
      }
      // leave the previous room so its events stop arriving
      for (const id of socket.rooms) if (id !== socket.id) socket.leave(id);
      await socket.join(roomId);
      socket.emit('joined-room', { roomId });
    } catch (error) {
      socket.emit('error', 'Error occurred while joining room');
    }
  });

  socket.on('send-message', async (data) => {
    const { roomId, text } = data || {};
    if (!roomId || !text?.trim()) return socket.emit('error', 'Room ID and message text are required');
    if (!socket.rooms.has(roomId)) return socket.emit('error', 'Join the room first');
    try {
      const message = await Message.create({ room: roomId, user: userId, text: text.trim() });
      const populated = await Message.findById(message._id)
        .populate('user', 'username displayName')
        .lean();
      io.to(roomId).emit('new-message', populated);
    } catch (error) {
      console.error('Error sending message:', error);
      socket.emit('error', 'Error occurred while sending message');
    }
  });

  const typing = (incoming, outgoing) => socket.on(incoming, (data) => {
    const roomId = data?.roomId;
    if (!roomId || !socket.rooms.has(roomId)) return;
    socket.to(roomId).emit(outgoing, { roomId, userId, username: user.username });
  });
  typing('typing-start', 'user-typing');
  typing('typing-stop', 'user-stop-typing');

  socket.on('disconnect', async () => {
    const others = await io.fetchSockets();
    if (others.some((s) => s.data.userId === userId)) return;
    onlineUsers.delete(userId);
    io.emit('user-offline', { userId });
  });
});

server.listen(PORT, () => console.log(`Server is running on port ${PORT}`));
