# 部署好友房间服务

下载并解压对应客户端版本的 `Hegemony-0.7.0-room-server.zip`，或者检出仓库。以下命令均从包含 `Game/` 和 `server/` 的目录执行，需要已启动的 Docker 和支持 `up --wait` 的 Compose v2。

## 同一局域网

```sh
sh server/deploy.sh
curl --fail http://127.0.0.1:8787/health
```

直接使用 Docker Compose 的等价命令为：

```sh
docker compose -f server/compose.yaml up -d --build --wait rooms
```

在 iPhone 或 Android 的联机设置填写 `http://服务器局域网IP:8787`。宿主机要允许来自局域网的 TCP 8787。修改宿主机端口可运行 `PORT=8877 sh server/deploy.sh` 并在手机上填写相同端口。

## 跨网络使用 HTTPS

将域名解析到服务器，开放 TCP 80 和 443，用实际域名替换示例：

```sh
ROOM_DOMAIN=game.example.com sh server/deploy.sh
curl --fail https://game.example.com/health
```

脚本同时启动 Caddy，为域名申请 HTTPS 证书。客户端填写 `https://game.example.com`。此模式下 8787 默认只绑定回环地址。如果已有 HTTPS 反向代理，可执行 `BIND_ADDR=127.0.0.1 sh server/deploy.sh`，让现有代理转发到 `http://127.0.0.1:8787`。

## 更新和运维

从新版解压目录用相同环境变量再次运行脚本即可更新。固定 Docker 卷 `sanguo-rooms` 保存房间、房主及席位凭证和棋局。如果之前用旧文档的 `docker run --name sanguo-rooms` 部署，请先运行 `docker stop sanguo-rooms` 释放端口，再执行部署脚本。新容器会挂载同名数据卷。若旧服务直接用 Node 运行，请先停止旧服务，并把旧 `var/` 目录中的完整 SQLite 数据备份、迁入该卷，确认容器的 `node` 用户可读写后再启动。

```sh
docker compose -f server/compose.yaml ps
docker compose -f server/compose.yaml logs --tail 100 rooms
docker compose -f server/compose.yaml --profile https down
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
