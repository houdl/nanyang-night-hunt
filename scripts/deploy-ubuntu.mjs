// 在开发机执行。只构建已提交的游戏，构建成功后单独通过 SSH 标准输入传送模型配置。
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { fileURLToPath } from 'node:url'
import { parseArgs, parseEnv } from 'node:util'

const cwd = fileURLToPath(new URL('..',import.meta.url))
const {values, positionals} = parseArgs({allowPositionals:true, options:{
  public:{type:'boolean'}, 'install-docker':{type:'boolean'},
  reuse:{type:'boolean'}, port:{type:'string',default:'3000'},
}})
const [host] = positionals
const {public:publish, reuse, port} = values
const ip = host?.split('@')[1]
if (positionals.length!==1 || !/^ubuntu@[0-9.]+$/.test(host) || !isIPv4(ip) ||
    !['80','3000'].includes(port) || (port==='80' && !publish) || (reuse && values['install-docker'])) {
  console.error('用法：node scripts/deploy-ubuntu.mjs ubuntu@服务器IPv4 [--install-docker | --reuse] [--public --port 80|3000]')
  process.exit(2)
}
const bind = publish ? '0.0.0.0' : '127.0.0.1'
const origin = new URL('http://' + (publish ? ip : bind) + ':' + port).origin
const git = (...args) => execFileSync('git',args,{cwd,maxBuffer:32*1024*1024})
const revision = reuse ? '' : git('rev-parse','--short=12','HEAD').toString().trim()
const image = 'nanyang-night-hunt:' + revision

function runRemote(script,input) {
  const command = "bash -c '" + script.replaceAll("'", "'\\''") + "'"
  const result = spawnSync('ssh', ['-T','-o','StrictHostKeyChecking=yes','-o','ForwardAgent=no',
    '-o','ClearAllForwardings=yes','-o','ConnectTimeout=10',host,command],
    {cwd,input,stdio:['pipe','inherit','inherit']})
  if (result.error || result.status !== 0) throw new Error('远端命令未完成，请查看上面的 SSH 或 Docker 错误')
}

const prelude = `
set -euo pipefail
umask 077
name=nanyang-night-hunt-demo
image=${image}
owner="io.nanyang-night-hunt.demo"
folder="$HOME/.config/nanyang-night-hunt"
mkdir -p "$folder"
exec 9>"$folder/deploy.lock"
flock -n 9 || { echo '另一次部署仍在运行'; exit 1; }
setup_docker() {
  engine=(docker)
  if ! docker info >/dev/null 2>&1; then
    engine=(sudo -n docker)
    sudo -n docker info >/dev/null || { echo '需要 Docker 权限或免密 sudo'; exit 1; }
  fi
  dc() { "\${engine[@]}" "$@"; }
  if dc container inspect "$name" >/dev/null 2>&1; then
    test "$(dc inspect -f '{{index .Config.Labels "io.nanyang-night-hunt.demo"}}' "$name")" = 'managed' ||
      { echo '同名容器不属于本脚本，已停止部署'; exit 1; }
  fi
}
`

function settings() {
  const env = parseEnv(readFileSync(new URL('../.env',import.meta.url),'utf8'))
  const keys = ['MODEL_BASE_URL','MODEL_NAME','MODEL_API_KEY']
  if (!keys.every(k => env[k]?.trim() && !/[\r\n\0]/.test(env[k]))) throw new Error('请检查 .env 中的三项模型配置')
  const url = URL.parse(env.MODEL_BASE_URL)
  if (url?.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw new Error('请检查 .env 中的 MODEL_BASE_URL')
  return keys.map(k=>k+'='+env[k].trim()+'\n').join('')
}

function build() {
  const config = settings()
  const source = git('archive','--format=tar',revision,'Dockerfile','.dockerignore','package.json',
    'package-lock.json','tsconfig.json','vite.config.mjs','index.html','public','src','server','scripts/standalone.mjs')
  console.log('在',host,'构建',image)
  runRemote(prelude + `
exec 3<&0 </dev/null
if ! command -v docker >/dev/null; then
  if [ "${!!values['install-docker']}" != true ] || ! grep -qx 'ID=ubuntu' /etc/os-release; then
    echo '未发现 Docker。在 Ubuntu 上可加 --install-docker 安装。'; exit 1
  fi
  sudo -n apt-get update
  sudo -n env DEBIAN_FRONTEND=noninteractive apt-get -y --no-remove install docker.io
  sudo -n systemctl enable --now docker
fi
setup_docker
dc build -t "$image" - <&3
`,source)
  console.log('构建完成，正在通过 SSH 传送运行配置并检查新容器')
  return config
}

function deploy() {
  const config = reuse ? '' : build()
  if (reuse) console.log('复用服务器已有镜像和模型配置，目标地址',origin)
  runRemote(prelude + `
setup_docker </dev/null
binding=$(dc port "$name" 3000/tcp 2>/dev/null || true)
if [ "${!!reuse}" = true ]; then
  test -s "$folder/.env" || { echo '找不到已部署的模型配置'; exit 1; }
  image=$(dc container inspect -f '{{.Image}}' "$name")
  if [ "$binding" = "${bind}:${port}" ] && [ "$(dc inspect -f '{{.State.Health.Status}}' "$name")" = healthy ]; then
    echo '当前映射已经生效，保留现有对局'
    exit 0
  fi
fi
if [ "${port}" = 80 ] && [ "$binding" != "0.0.0.0:80" ]; then
  used=$(ss -H -ltn 'sport = :80')
  if [ -n "$used" ]; then echo '服务器 TCP 80 已占用，原容器保持不变'; exit 1; fi
fi
file=$(mktemp "$folder/.env.XXXXXX")
candidate=""
previous=""
renamed=0
running=0
rollback() {
  rm -f "$file"
  if [ -n "$candidate" ]; then dc rm -f "$candidate" >/dev/null || true; fi
  if [ "$renamed" = 1 ]; then dc rename "$previous" "$name" || true; fi
  if [ "$running" = 1 ]; then dc start "$previous" >/dev/null || true; fi
}
trap rollback EXIT
${reuse ? 'cat "$folder/.env" >"$file"' : 'cat >"$file"'}
chmod 600 "$file"
test "$(wc -l <"$file")" -eq 3
candidate=$(dc create --label "$owner=managed" --env-file "$file" --restart unless-stopped \
  --mount type=volume,source="$name-budget",target=/data \
  -e NIGHT_HUNT_PUBLIC_ORIGIN=${origin} -p ${bind}:${port}:3000 "$image")
if dc container inspect "$name" >/dev/null 2>&1; then
  previous=$(dc inspect -f '{{.Id}}' "$name")
  if [[ "$binding" == *":${port}" ]] && [ "$(dc inspect -f '{{.State.Running}}' "$previous")" = true ]; then
    running=1
    dc stop "$previous" >/dev/null
  fi
  dc rename "$previous" "$name-old-$$"
  renamed=1
fi
dc rename "$candidate" "$name"
dc start "$candidate" >/dev/null
for attempt in {1..45}; do
  status=$(dc inspect -f '{{.State.Health.Status}}' "$candidate")
  if [ "$status" = healthy ]; then
    mv -f "$file" "$folder/.env"
    trap - EXIT
    if [ -n "$previous" ]; then
      if [ "$running" = 0 ]; then dc stop "$previous" >/dev/null; fi
      dc rm "$previous" >/dev/null
    fi
    echo '容器内部 /healthz 已通过'
    exit 0
  fi
  sleep 1
done
echo '健康检查超时，撤销本次容器切换'
exit 1
`,config)
  if (!publish) {
    console.log('已在远端本机启动，可用以下命令建立测试隧道')
    console.log('ssh -N -L 127.0.0.1:3000:127.0.0.1:3000',host)
    console.log('隧道建立后打开',origin)
    return
  }
  console.log('从本机检查',origin)
  const check = spawnSync(process.execPath,['scripts/check-coop.mjs',origin],{cwd,stdio:'inherit'})
  if (check.status !== 0) throw new Error('远端容器已启动，外部游戏检查失败。请核实部署版本、TCP '+port+' 的来源限制及本机依赖。')
  console.log('游戏地址',origin)
}

try { deploy() }
catch(error) {
  console.error(error.message)
  process.exitCode=1
}
