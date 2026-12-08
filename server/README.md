# 部署好友房间服务

下载并解压对应客户端版本的 `Hegemony-0.7.0-room-server.zip`，或者检出仓库。以下命令均从包含 `Game/` 和 `server/` 的目录执行，需要已启动的 Docker 和支持 `up --wait` 的 Compose v2。

## 部署 HTTP 服务

```sh
sh server/deploy.sh
curl --fail http://127.0.0.1:8787/health
```

脚本只启动 `rooms`，默认将 HTTP 端口发布到宿主机的 `127.0.0.1:8787`。也可以直接运行：

```sh
docker compose -f server/compose.yaml up -d --build --wait rooms
```

## 接入现有 Nginx

如果 Nginx 运行在同一台宿主机，将下面的配置放入游戏域名已有的 HTTPS `server` 块中，沿用该域名的证书：

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
}
```

用 `nginx -t` 检查配置并按现有方式重载。访问 `https://你的游戏域名/health` 验证转发，手机联机设置填写 `https://你的游戏域名`。

如果 Nginx 也运行在 Docker 容器中，可将 Nginx 加入房间服务的 `hegemony_default` 网络，将上面的上游改为 `http://rooms:8787`。可在 Nginx 的 Compose 项目里把这个网络声明为外部网络并加入 Nginx 服务，以便容器重建后继续连接。

如果 Nginx 在另一台主机，部署时用 `BIND_ADDR=服务器内网IP sh server/deploy.sh`，Nginx 转发到该内网 IP 的 8787 端口。同一局域网的手机也可通过这个内网地址直连。修改宿主机端口可设置 `PORT=8877`。

## 更新和运维

如果之前启用了旧包的 Caddy，请先在**旧版目录**运行以下命令，释放 80 和 443 端口，保留现有数据卷：

```sh
docker compose -f server/compose.yaml --profile https rm --stop --force https
```

从新版解压目录用相同环境变量再次运行脚本即可更新。固定 Docker 卷 `sanguo-rooms` 保存房间、房主及席位凭证和棋局。如果之前用旧文档的 `docker run --name sanguo-rooms` 部署，请先运行 `docker stop sanguo-rooms` 释放端口，再执行部署脚本。新容器会挂载同名数据卷。若旧服务直接用 Node 运行，请先停止旧服务，并把旧 `var/` 目录中的完整 SQLite 数据备份、迁入该卷，确认容器的 `node` 用户可读写后再启动。

```sh
docker compose -f server/compose.yaml ps
docker compose -f server/compose.yaml logs --tail 100 rooms
docker compose -f server/compose.yaml down
```

上述停止命令保留数据卷。升级前可使用 SQLite 在线备份，或停服备份整个卷。旧八位房间码在首次启动新版服务时迁移为六位数字，历史入口可用原设备凭证找回对应房间。请一并更新手机端。

## 房间与回合

玩家昵称默认是“神秘玩家”。在联机设置中修改后，创建、加入或返回房间时采用该昵称。房主创建房间并分享六位数字（保留开头的零）。每位玩家独占一个势力，至少两人入座后开局。存档与席位保存在服务端，暂离后从本机历史记录返回。

每月按入座顺序行动，所有真人结束后推进电脑势力。战斗按攻守交接，外交由接收方答复，随后恢复原来的行动顺序。等待玩家可催促当前操作人，对方会看到发起者的昵称。同一人在同一轮催促之间至少间隔 15 秒。

房主可在历史房间、候场大厅或对局顶部进入「房间管理」，确认解散后删除该房间及存档。其他玩家下次同步或返回时会清除本机对应记录。

## 直接运行与测试

```sh
node server/server.cjs
node tests/rooms.cjs
```

使用 Node.js 24。环境变量 `HOST`、`PORT`、`ROOM_DB` 可覆盖监听地址、端口和 SQLite 文件路径。
