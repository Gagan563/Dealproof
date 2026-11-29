import { createServer } from "node:http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { createApp } from "./app.js";
export function createRuntime(db, secret) {
  const server = createServer();
  const io = new Server();
  const app = createApp(db, { secret, io });
  server.on("request", app);
  io.attach(server);
  io.use(async (socket, next) => {
    try {
      const claims = jwt.verify(socket.handshake.auth.token, secret, {
        issuer: "dealproof",
        audience: "procurement",
        algorithms: ["HS256"],
      });
      const [user] = await db.all("SELECT id,org_id FROM users WHERE id=?", [
        claims.sub,
      ]);
      if (!user) throw Error("Unknown user");
      socket.data.user = user;
      next();
    } catch {
      next(Error("Unauthorized"));
    }
  });
  io.on("connection", (socket) => socket.join(socket.data.user.org_id));
  return { app, server, io };
}
