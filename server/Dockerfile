FROM node:24-bookworm-slim
WORKDIR /app
COPY Game/*.js ./Game/
COPY server/*.cjs ./server/
RUN mkdir -p /app/var && chown node:node /app/var
USER node
ENV PORT=8787 ROOM_DB=/app/var/rooms.sqlite
EXPOSE 8787
VOLUME ["/app/var"]
CMD ["node","server/server.cjs"]
