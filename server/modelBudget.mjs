import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { AGENT_CONFIG } from '../src/game/agentConfig.ts'

const limit=AGENT_CONFIG.dailyBudgetMicros
const budgetFile=dir=>join(dir,'budget.sqlite')
const budgetDir=directory=>directory || join(homedir(),'.local','state','nanyang-night-hunt')
const beijingDay=now=>new Date(now+8*3_600_000).toISOString().slice(0,10)
export const maxOutputTokens=1024
export const isMiniMaxFlash=model=>model?.toLowerCase()==='minimax-m3.1-flash'
// 沿用战报费率，每百万输入 1 元、输出 4 元。整数单位为百万分之一元。
export const costMicros=(input,output)=>input+4*output

// 提示词由服务端生成。按整份请求的 UTF-8 字节数再留 512 个模板 token，
// 输出按实际发送的上限预占。网关加价和供应商的额外计费仍以账单为准。
export const reservationMicros=body=>costMicros(Buffer.byteLength(body)+512,maxOutputTokens)

function charge(held,{input,output,total}={}) {
  const known=costMicros(input??0,output??0)
  if(input!==undefined && output!==undefined && total===input+output)
    return {amount:known,confirmed:known}
  // 缺少或矛盾的明细不能拿来退款。未分类的 token 按较贵的输出计。
  const unknown=Math.max(0,(total??0)-(input??0)-(output??0))
  return {amount:Math.max(held,known+costMicros(0,unknown)),confirmed:0}
}

// 仅供服务器本机查询。查看不会建库、改写计数或请求模型。
export function budgetStatus(directory,now=Date.now()) {
  const file=budgetFile(budgetDir(directory)),day=beijingDay(now)
  let row
  if(existsSync(file)) {
    const { DatabaseSync }=process.getBuiltinModule('node:sqlite')
    const db=new DatabaseSync(file,{readOnly:true})
    try {
      row=db.prepare('SELECT micros,confirmed FROM daily WHERE day=?').get(day)
    } finally { db.close() }
  }
  const {micros=0,confirmed=0}=row??{}
  return {day,file,limit,micros,confirmed,remaining:Math.max(0,limit-micros)}
}

// 每天一行，仅存日期和金额。同盘多个进程靠 SQLite 的条件写入争用最后一笔预算。
// 预扣先于网络请求落盘，进程崩溃或退款失败时保留预扣。锁忙或存储故障不调用模型。
export function dailyBudget(directory) {
  const dir=budgetDir(directory)
  const file=budgetFile(dir)
  let warned=false
  function write(operation) {
    let db
    try {
      const { DatabaseSync }=process.getBuiltinModule('node:sqlite')
      mkdirSync(dir,{recursive:true,mode:0o700})
      db=new DatabaseSync(file)
      db.exec('PRAGMA busy_timeout=100')
      return operation(db)
    } catch {
      if(!warned)console.warn('模型日预算账本读写失败，请检查持久化目录及权限。')
      warned=true
      return false
    } finally {
      db?.close()
    }
  }
  return function reserve(model,body,now) {
    if(!isMiniMaxFlash(model))return
    const day=beijingDay(now)
    const held=reservationMicros(body)
    if(held>limit)return
    const booked=write(db=>{
      db.exec(`CREATE TABLE IF NOT EXISTS daily (
        day TEXT PRIMARY KEY, micros INTEGER NOT NULL CHECK(micros>=0),
        confirmed INTEGER NOT NULL DEFAULT 0 CHECK(confirmed BETWEEN 0 AND micros)
      ) STRICT`)
      return db.prepare(`INSERT INTO daily(day,micros) VALUES(?,?)
        ON CONFLICT(day) DO UPDATE SET micros=micros+excluded.micros
        WHERE micros+excluded.micros<=?`).run(day,held,limit).changes===1
    })
    if(!booked)return
    let settled=false
    return tokens=>{
      if(settled)return
      settled=true
      const {amount,confirmed}=charge(held,tokens)
      const delta=Math.min(limit,amount)-held
      if(delta || confirmed)write(db=>db.prepare(
        'UPDATE daily SET micros=micros+?, confirmed=confirmed+? WHERE day=?'
      ).run(delta,Math.min(limit,confirmed),day))
    }
  }
}
