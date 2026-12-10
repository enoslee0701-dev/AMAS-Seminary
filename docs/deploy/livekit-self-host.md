# 语音服务器（LiveKit 自建）上线步骤

2026-12-10 定了自建（见 [decisions-2026-12-10-voice.md](../csc/decisions-2026-12-10-voice.md)）。本文给 Enos（或帮忙上线的同工）照着做。

**CSC 没有部署任何东西。** 买服务器、买域名、改生产环境变量，都要 Enos 亲手做。

做完以后，房间里的「加入语音」才会出现，并且真的能听到声音。没做之前，麦位、排麦、计时、公屏照常能用，只是没有声音。

---

## 0. 要准备的东西

| 东西 | 要求 | 说明 |
|---|---|---|
| 一台云服务器 | 4–8 核 CPU、8 GB 内存、Ubuntu 22.04 或 24.04、固定公网 IP | 容量估算见设计文档 §7.10：台上最多 9 人，几百人在听，4–8 核够用；以压测为准 |
| 一个域名下的两个子域名 | 例：`voice.amas.example`（主域名）、`voice-turn.amas.example`（TURN） | 两个都指向这台服务器的 IP（DNS A 记录） |
| 一台装了 Docker 的电脑 | 只用来生成配置文件 | 不是服务器本身 |

## 1. 生成配置（在自己电脑上）

用 LiveKit 官方的配置生成器，不要手写：

```bash
docker pull livekit/generate
docker run --rm -it -v$PWD:/output livekit/generate
```

生成器会一步步问问题，照下面回答：

- 主域名填 `voice.amas.example`；
- TURN 域名填 `voice-turn.amas.example`；
- 不需要 Ingress 和 Egress（直播推流、录制都用不到，而且现在定的是不录音）。

答完后会生成一个以域名命名的文件夹，里面有：

- `caddy.yaml`
- `docker-compose.yaml`
- `livekit.yaml`
- `redis.conf`
- `init_script.sh`，或者 `cloud_init.xxxx.yaml`

**接下来记下 API key 和 secret。** 打开 `livekit.yaml`，`keys:` 下面那一行就是 `<API key>: <secret>`，第 4 步要用。

- secret 只放在服务器上，**不要**发到群里，也不要写进 App。

## 2. 加上「掉线即时下麦」的回调

在 `livekit.yaml` 末尾加上下面几行。`<API key>` 用上一步记下的那个；域名换成后端的正式地址（BLOCKED A-08）。

```yaml
webhook:
  api_key: <API key>
  urls:
    - https://<后端域名>/api/voice/webhook
```

后端收到回调时会先用同一对 key/secret 验签名，签名不对一律拒绝。验过之后，如果断线的人正坐在麦位上，就立刻让他下麦。

- 代码在 `backend/src/routes/voiceWebhook.ts`。
- 不配这一段也能用，只是掉线的人要等大约 30 秒的在线超时才会被请下麦位。

## 3. 装到服务器上

两种方式任选一种：

- **新开服务器时**：把 `cloud_init.xxxx.yaml` 的内容贴进云服务商的「User data（用户数据）」栏。
- **已经开好的服务器**：把 `init_script.sh` 传上去，SSH 登录后运行：

  ```bash
  sudo ./init_script.sh
  ```

脚本做了三件事：

1. 安装 Docker；
2. 把配置放到 `/opt/livekit`；
3. 建一个系统服务 `livekit-docker`。

如果第 2 步是在装完之后才加的，改 `/opt/livekit/livekit.yaml`，然后运行：

```bash
sudo systemctl restart livekit-docker
```

### 防火墙要开的端口

云服务商控制台里的「安全组」也要开同样的端口：

| 端口 | 协议 | 用途 |
|---|---|---|
| 443 | TCP | 主连接（HTTPS），以及 TURN/TLS（穿透公司、学校网络） |
| 80 | TCP | 申请 TLS 证书 |
| 7881 | TCP | WebRTC 走 TCP |
| 3478 | UDP | TURN/UDP |
| 50000–60000 | UDP | WebRTC 走 UDP（语音主要走这里） |

## 4. 告诉后端和 App

后端用的是生产环境变量，只放在服务器上：

```
LIVEKIT_URL=wss://voice.amas.example
LIVEKIT_API_KEY=<API key>
LIVEKIT_API_SECRET=<secret>
```

App 是打包时的环境变量，这一个不是机密：

```
VITE_VOICE_TRANSPORT=livekit
```

后端配好三个变量后，进房接口会告诉 App「语音可用」（`voiceCapability.available`），App 才显示「加入语音」。三个里少一个，后端就当语音不可用，App 不显示入口，不会留一个点了就失败的按钮。

## 5. 检查是否上线成功

在服务器上检查：

```bash
systemctl status livekit-docker            # 应为 active (running)
cd /opt/livekit && sudo docker-compose logs # 找 "certificate obtained successfully"
host voice.amas.example                    # 应显示这台服务器的 IP
curl http://voice.amas.example             # 应很快返回 404，不应卡住
```

日志里没有 "certificate obtained successfully"，说明外网连不进这台服务器。这时检查两处：DNS 有没有指对，80 和 443 端口有没有开。

在 App 里检查：

1. 两台手机、两个账号，进同一间自建房。
2. 一个人上麦、开麦说话，另一个人应该能听到。
3. 主持闭掉说话人的麦，说话那台手机的麦克风指示灯应该熄灭。
4. 说话的人关掉网络，大约几秒内应该自动下麦（这是第 2 步回调的效果）。
5. 打开 `?voiceDebug=1`，可以看到连接状态、订阅了几路声音（开发版才有）。

完整的真机验收清单见 BLOCKED 里的 T-031。

## 6. 出问题时怎么退回

- **先关语音**：服务器上运行 `sudo systemctl stop livekit-docker`，或者去掉后端那三个变量后重启后端。App 会自动不再显示「加入语音」，其余功能照常。
- **升级**：改 `/opt/livekit/docker-compose.yaml` 里 livekit 镜像的版本号，然后重启服务。

## 参考

- [LiveKit · Self-hosting · Virtual machines](https://docs.livekit.io/transport/self-hosting/vm/)
- [LiveKit · Ports and firewall](https://docs.livekit.io/transport/self-hosting/ports-firewall/)
