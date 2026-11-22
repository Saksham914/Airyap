# Airyap — self-hosting guide

This is the same app you are using here, packaged to run on your own
domain so real strangers anywhere can match with each other.

## What you need
- A domain name (e.g. yourchat.com) pointed at your server
- A small VPS or any Node host (Render, Railway, Fly.io, a $5 VPS…)
- HTTPS — voice chat (WebRTC getUserMedia) only works on https:// or localhost
- Optional but recommended for voice across strict NATs: a TURN server
  (coturn on the same VPS, or a hosted TURN provider)

## Run the realtime server
1. Put server.js in a folder, and your page files in ./public
   (the page from this artifact, or any static build).
2. npm install express socket.io
3. node server.js            # listens on PORT, default 3000
4. Put it behind HTTPS: Caddy (automatic certificates) is the easy route:
       yourchat.com { reverse_proxy localhost:3000 }
   or nginx + certbot with a websocket-capable proxy block.

## Point the page at it
In the page's client code, connect Socket.IO to your domain and swap the
polling calls for socket events — the event names on the server
(join, matched, message, typing, offer, answer, ice, next, leave,
report, block, game-start, game-move) mirror the actions used here.

## Voice quality checklist
- Add your TURN server to the RTCPeerConnection iceServers config:
    { urls: "turn:turn.yourchat.com:3478", username: "…", credential: "…" }
  next to the default STUN entry (stun:stun.l.google.com:19302).
- Test with two phones on different networks before launch.

## Safety & moderation (do not skip)
- Reports are collected in the `reports` array — persist them and review.
- Blocks are per anonymous id; for a public launch add IP-rate limits on
  join, a profanity filter on text, and an age gate (18+) on the landing page.
- Publish Terms + Privacy pages; anonymous voice chat is regulated
  differently by country — check yours.

## Scaling note
State is in memory, which is perfect up to a few thousand concurrent
users on one process. Beyond that, move the queue/rooms to Redis and run
multiple Socket.IO nodes with the Redis adapter.
