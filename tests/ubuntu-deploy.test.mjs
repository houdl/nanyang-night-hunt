import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// 只给部署脚本提供假的 SSH。临时项目内没有 .env，配置只存在于模拟服务器。
function deploy(t, { port, current = 3000, busy = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'hunt-ports-'))
  t.after(() => rmSync(dir, {recursive:true, force:true}))
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(new URL('../scripts/deploy-ubuntu.mjs', import.meta.url), join(dir, 'scripts/deploy-ubuntu.mjs'))
  writeFileSync(join(dir, 'scripts/check-coop.mjs'), 'console.log("probe", process.argv[2])')
  const folder = join(dir, '.config/nanyang-night-hunt')
  mkdirSync(folder, {recursive:true})
  writeFileSync(join(folder, '.env'), 'MODEL_API_KEY=stub\nMODEL_NAME=test\nMODEL_BASE_URL=https://example.test\n')
  const stub = (name, code) => writeFileSync(join(dir, name), '#!/bin/bash\nset -eu\n'+code, {mode:0o700})
  stub('ssh', 'export PATH="$HOME:/bin:/usr/bin"\ntest -z "$(cat)"\nexec /bin/bash -c "${!#}"')
  stub('flock', 'exit 0')
  stub('ss', busy ? 'echo "LISTEN 0 128 *:80 *:*"' : 'exit 0')
  stub('docker', `
echo "$*" >> "$HOME/log"
case "$*" in
  port*) echo 0.0.0.0:${current} ;;
  *Config.Labels*) echo managed ;;
  *'{{.Image}}'*) echo sha256:existing ;;
  *'{{.Id}}'*) echo previous ;;
  *Health.Status*) echo healthy ;;
  *State.Running*) echo true ;;
  create*) cmp "$5" "$HOME/.config/nanyang-night-hunt/.env"; echo candidate ;;
  build*) exit 1 ;;
esac`)
  const args = ['scripts/deploy-ubuntu.mjs','ubuntu@192.0.2.10','--public','--reuse']
  if (port) args.push('--port', String(port))
  const result = spawnSync(process.execPath, args, {
    env:{HOME:dir,PATH:dir}, cwd:dir, encoding:'utf8', timeout:15000,
  })
  return {...result, log:readFileSync(join(dir,'log'),'utf8')}
}

test('切到 80 复用远端镜像和配置，游戏校验使用不带默认端口的地址', t => {
  const {status,stderr,stdout,log} = deploy(t,{port:80})
  assert.equal(status,0,stderr)
  assert.ok(log.includes('--mount type=volume,source=nanyang-night-hunt-demo-budget,target=/data'))
  assert.match(log,/NIGHT_HUNT_PUBLIC_ORIGIN=http:\/\/192\.0\.2\.10 -p 0\.0\.0\.0:80:3000 sha256:existing/)
  assert.match(stdout,/^probe http:\/\/192\.0\.2\.10$/m)
  assert.match(log,/Health\.Status[^\n]*candidate\nstop previous/)
})

test('80 已被其他服务使用时保留原容器', t => {
  const {status,stdout,log} = deploy(t,{port:80,busy:true})
  assert.equal(status,1)
  assert.match(stdout,/80 已占用/)
  assert.doesNotMatch(log,/^(create|stop|rm|rename) /m)
})

test('未指定外部端口时仍使用 3000', t => {
  const {status,stderr,stdout,log} = deploy(t,{current:80})
  assert.equal(status,0,stderr)
  assert.match(log,/NIGHT_HUNT_PUBLIC_ORIGIN=http:\/\/192\.0\.2\.10:3000 -p 0\.0\.0\.0:3000:3000 /)
  assert.match(stdout,/^probe http:\/\/192\.0\.2\.10:3000$/m)
})
