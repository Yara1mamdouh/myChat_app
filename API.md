# API
- POST /api/auth/register `{username,email,password}`
- POST /api/auth/login `{email,password}`
- GET, POST /api/rooms
- GET /api/rooms/:id
- GET /api/rooms/:id/messages?limit&skip

## Socket events
Client: join-room, send-message, typing-start, typing-stop
Server: joined-room, new-message, user-online, user-offline, user-typing, user-stop-typing, error
