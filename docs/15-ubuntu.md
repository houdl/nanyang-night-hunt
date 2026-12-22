# Ubuntu 部署与双人测速

新旧两站各有一套内存房间，测试期间保留原站点。两名玩家必须打开同一个站点。

## 从 Mac 部署

在仓库根目录使用项目的 Node 版本，确保已安装依赖并且能正常 SSH 登录。首次连接请先核对主机指纹。将示例 IP 换成目标 Ubuntu 服务器的 IPv4 地址。

```sh
node scripts/deploy-ubuntu.mjs ubuntu@192.0.2.10 --install-docker --public
```

- `--install-docker` 仅在缺少 Docker 时通过 Ubuntu 软件源安装并启动 `docker.io`，需要免密 sudo。已有 Docker 且账号能使用它时可省略。
- `--public` 发布主机 TCP 3000 端口，供同事从 `http://192.0.2.10:3000` 进入。这个 HTTP 地址仅用于受限试跑。请在云安全组限制来源为测试网络，脚本不会改安全组或防火墙。[Docker 端口发布说明](https://docs.docker.com/engine/network/port-publishing/)
- 省略 `--public` 时只绑定服务器的 `127.0.0.1:3000`。可按脚本提示建立 SSH 隧道，在本机打开 `http://127.0.0.1:3000`。隧道地址只适合自己测试。
- 使用当前 Git 提交中的构建文件。未提交的游戏改动不会上线。镜像构建完成后，通过第二次 SSH 单独传送本机 `.env` 中的 `MODEL_BASE_URL`、`MODEL_NAME` 和 `MODEL_API_KEY`，不带 `.env.local`。远端文件为 `~/.config/nanyang-night-hunt/.env`，权限 600。不要分享原始 Docker inspect 输出或密钥。

远端仅启动一个 `nanyang-night-hunt-demo` 容器，网页、`/coop` 和模型接口共用端口。重新执行会替换本脚本管理的容器，正在进行的对局会结束。新容器启动失败或内部健康检查超时会尝试恢复旧容器。外部测速失败不会自动回滚，请先检查安全组和访问地址。脚本不会替换其他同名容器。

## 将已有容器的对外端口切换到 80

在 Mac 的项目目录执行下方命令，将 IP 换成实际地址。服务器需要有空闲的 TCP 80 端口，安全组需允许测试网络访问它。

```sh
node scripts/deploy-ubuntu.mjs ubuntu@192.0.2.10 --public --port 80 --reuse
```

`--reuse` 使用原容器的镜像和服务器上的模型配置，无需重新构建或上传本机配置。外部地址改成 `http://192.0.2.10`，容器内部继续监听 3000。切换后请用新地址重新邀请队友。改回原端口时将 `80` 换成 `3000`。以后发布新代码时保留 `--public --port 80`，去掉 `--reuse`。切换端口不会改变服务器所在区域。

## 比较延迟

公开端口模式部署成功后自动测速。在同一台 Mac、同一网络下，可分别对两个站点重复执行以下命令，替换示例域名和 IP。

```sh
node scripts/check-coop.mjs https://hunt.example.com
node scripts/check-coop.mjs http://192.0.2.10:3000
```

检查会访问 `/healthz`，在一条 WebSocket 连接上测 10 次往返，再用两个席位开房并确认各自收到首帧。测试不发送战斗输入，不触发模型。对照往返延迟的中位数和最高值后，再在真实双人战斗中按 **I** 查看 FPS、延迟和快照频率。服务器上的健康检查无法衡量玩家的网络延迟。

## 赛后停服

在目标服务器运行 `sudo docker stop nanyang-night-hunt-demo`，并收回临时开放的访问规则。停服会保留配置和容器。正式长期开放时，建议使用域名和 HTTPS，代理透传原始 Host 和 WebSocket 升级头，容器的 `NIGHT_HUNT_PUBLIC_ORIGIN` 需与实际访问的 HTTPS 地址一致。当前试跑脚本使用 HTTP。
