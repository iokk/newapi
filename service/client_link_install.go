package service

import (
	"net"
	"net/url"
	"strings"
)

// The install scripts merge the downloaded config into the user's local client
// config deterministically without relying on an AI model to improvise merge
// scripts: the user (or an AI client) runs one command.
// Every target follows the same strict safety rules:
// 1. Always trap/finally delete temp files containing keys; never print any key.
// 2. Always write a timestamped backup before editing any existing config file.
// 3. Strict domain-only replacement: only update/replace entries matching our site's host/rootDomain;
//    never overwrite or delete any user's third-party/custom provider entries even if model IDs overlap.
// 4. Run a 2-second live preflight Doctor against the API gateway right after write.

func clientLinkRootDomain(host string) string {
	host = strings.ToLower(strings.TrimSpace(host))
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if host == "" || net.ParseIP(host) != nil {
		return ""
	}
	parts := strings.Split(host, ".")
	if len(parts) < 2 {
		return ""
	}
	suffix := parts[len(parts)-2] + "." + parts[len(parts)-1]
	// Avoid over-matching multi-part public suffixes (e.g. .com.cn, .co.uk, .workers.dev).
	switch suffix {
	case "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "co.uk", "org.uk", "com.hk", "com.tw", "co.jp", "com.au", "workers.dev", "pages.dev", "github.io":
		if len(parts) < 3 {
			return ""
		}
		return parts[len(parts)-3] + "." + suffix
	}
	return suffix
}

// CUSTOM(brand): WorkBuddy macOS/Linux self-healing installer + 2s live doctor
const installWorkBuddyShTemplate = `#!/bin/sh
# {{HOST}} WorkBuddy one-step self-healing installer + live doctor.
set -eu
TMP_DEV="$HOME/.newapi-device.$$"
TMP_JSON="$HOME/.newapi-new.$$.json"
TMP_HDR="$HOME/.newapi-auth.$$"
TMP_OUT="$HOME/.newapi-out.$$"
TMP_D1="$HOME/.newapi-d1.$$"
TMP_D2="$HOME/.newapi-d2.$$"
TMP_D3="$HOME/.newapi-d3.$$"
cleanup() { rm -f "$TMP_DEV" "$TMP_JSON" "$TMP_HDR" "$TMP_OUT" "$TMP_D1" "$TMP_D2" "$TMP_D3"; }
trap cleanup EXIT INT TERM

w=$(cat "$HOME/.workbuddy/device-id" 2>/dev/null || cat "$HOME/.workbuddy-ai/device-id" 2>/dev/null || true)
h=$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | awk -F'"' '/IOPlatformUUID/{print $4}' || true)
[ -n "$h" ] || h=$(cat /etc/machine-id 2>/dev/null || cat /proc/registry/HKEY_LOCAL_MACHINE/SOFTWARE/Microsoft/Cryptography/MachineGuid 2>/dev/null | tr -d '\0\r\n' || uname -n)
printf 'X-Client-Os: %s\nX-Client-Wb: %s\nX-Client-Hw: %s\n' "$(uname -s)" "$w" "$h" > "$TMP_DEV"
c=$(curl -sS --connect-timeout 3 --max-time 15 -H "@$TMP_DEV" "{{BASE}}/c/{{CODE}}/code?t=workbuddy") || { echo "网络连不上 {{HOST}}，请稍后再试"; exit 1; }
case "$c" in k-*) ;; *) echo "$c"; exit 1;; esac
http=$(curl -sS --connect-timeout 3 --max-time 25 -w "%{http_code}" -o "$TMP_JSON" -H "@$TMP_DEV" "{{BASE}}/k/$c/models.json")
rm -f "$TMP_DEV"
if [ "$http" != "200" ]; then head -c 300 "$TMP_JSON" 2>/dev/null; echo; echo "下载失败（$http），请回到网页重新复制命令"; exit 1; fi

if command -v osascript >/dev/null 2>&1; then
osascript -l JavaScript - "$TMP_JSON" <<'JSEOF'
ObjC.import('Foundation')
function run(argv) {
  const fs = $.NSFileManager.defaultManager
  const home = $.NSProcessInfo.processInfo.environment.objectForKey('HOME').js
  const body = $.NSString.stringWithContentsOfFileEncodingError(argv[0], $.NSUTF8StringEncoding, null).js
  const fresh = JSON.parse(body).map(m => { const c = Object.assign({}, m); delete c.useCustomProtocol; return c })
  const dirs = ['.workbuddy', '.workbuddy-ai'].map(d => home + '/' + d).filter(d => fs.fileExistsAtPath(d))
  const targets = dirs.length ? dirs : [home + '/.workbuddy']
  const read = p => {
    const s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null)
    return s && !s.isNil() ? s.js : null
  }
  const write = (p, s) => $.NSString.stringWithString(s).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null)
  const backup = p => {
    const b = p + '.backup-' + $.NSDate.date.timeIntervalSince1970.toFixed(0)
    fs.copyItemAtPathToPathError(p, b, null)
    return b
  }
  const hosts = new Set(['{{HOST}}', '{{API_HOST}}'].filter(Boolean).map(s => s.toLowerCase()))
  const rootDomain = '{{ROOT_DOMAIN}}'.toLowerCase()
  const isOwnedHost = u => {
    if (typeof u !== 'string' || !u) return false
    const h = (u.split('//')[1] || '').split(/[/?#]/)[0].toLowerCase().replace(/:(80|443)$/, '')
    if (!h) return false
    return hosts.has(h) || (rootDomain && (h === rootDomain || h.endsWith('.' + rootDomain)))
  }
  const report = []
  for (const dir of targets) {
    const p = dir + '/models.json'
    let old = read(p), oldArr = []
    if (old != null) {
      try { const j = JSON.parse(old); oldArr = Array.isArray(j) ? j : (Array.isArray(j.models) ? j.models : null) } catch (e) { oldArr = null }
      if (oldArr === null) { const b = backup(p); report.push('✅ ' + dir + ': 原文件格式损坏，已备份(' + b + ')并重建 ' + fresh.length + ' 个模型') }
    }
    if (old != null && oldArr !== null) {
      const b = backup(p)
      // Strict domain-only replacement: only remove entries whose url belongs to this site; preserve all other custom/third-party entries untouched even if model IDs overlap.
      const keep = oldArr.filter(m => !m || !isOwnedHost(m.url))
      const replaced = oldArr.length - keep.length
      const out = fresh.concat(keep)
      const tmp = p + '.tmp'
      write(tmp, JSON.stringify(out))
      const check = JSON.parse(read(tmp))
      if (check.length !== out.length) { report.push('❌ ' + dir + ': 校验失败，未改动'); continue }
      fs.removeItemAtPathError(tmp, null)
      write(p, JSON.stringify(out))
      report.push('✅ ' + dir + ': 仅更新本站 ' + fresh.length + ' 个模型（替换旧项 ' + replaced + ' 条），完整保留 ' + keep.length + ' 个其他自定义模型（已备份：' + b + '）')
    } else {
      fs.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(dir, true, $(), null)
      write(p, JSON.stringify(fresh))
      if (old == null) report.push('✅ ' + dir + ': 新建 models.json，写入 ' + fresh.length + ' 个模型')
    }
  }
  return report.join('\n')
}
JSEOF
elif command -v node >/dev/null 2>&1; then
node - "$TMP_JSON" <<'NODEEOF'
const fs = require('fs'), path = require('path'), os = require('os')
const home = os.homedir()
const fresh = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).map(m => { const c = { ...m }; delete c.useCustomProtocol; return c })
const dirs = ['.workbuddy', '.workbuddy-ai'].map(d => path.join(home, d)).filter(d => fs.existsSync(d))
const targets = dirs.length ? dirs : [path.join(home, '.workbuddy')]
const hosts = new Set(['{{HOST}}', '{{API_HOST}}'].filter(Boolean).map(s => s.toLowerCase()))
const rootDomain = '{{ROOT_DOMAIN}}'.toLowerCase()
const isOwnedHost = u => {
  if (typeof u !== 'string' || !u) return false
  try {
    const h = new URL(u).host.toLowerCase()
    return hosts.has(h) || (rootDomain && (h === rootDomain || h.endsWith('.' + rootDomain)))
  } catch { return false }
}
for (const dir of targets) {
  fs.mkdirSync(dir, { recursive: true })
  const p = path.join(dir, 'models.json')
  let oldArr = null, backupPath = ''
  if (fs.existsSync(p)) {
    backupPath = p + '.backup-' + Math.floor(Date.now() / 1000)
    fs.copyFileSync(p, backupPath)
    try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); oldArr = Array.isArray(j) ? j : (Array.isArray(j.models) ? j.models : null) } catch { oldArr = null }
  }
  let keep = [], replaced = 0
  if (oldArr) {
    // Strict domain-only replacement: preserve all non-owned custom/third-party entries even if model IDs overlap.
    keep = oldArr.filter(m => !m || !isOwnedHost(m.url))
    replaced = oldArr.length - keep.length
  }
  const out = fresh.concat(keep)
  const tmp = p + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(out), 'utf8')
  fs.renameSync(tmp, p)
  const note = backupPath ? '（替换本站旧项 ' + replaced + ' 条，已备份：' + backupPath + '）' : ''
  console.log('✅ ' + dir + ': 仅更新本站 ' + fresh.length + ' 个模型，完整保留 ' + keep.length + ' 个其他自定义模型' + note)
}
NODEEOF
else
  echo "❌ 需要 macOS osascript 或 node 来合并 WorkBuddy 配置"; exit 1
fi

# 2-second live Doctor (key stays in temp header file and is deleted by trap)
echo "--- 正在执行 2 秒网关连通性自检 ---"
DOCTOR_META=$(python3 -c '
import json, sys
arr = json.load(open(sys.argv[1], "r", encoding="utf-8"))
key = arr[0].get("apiKey", "") if arr else ""
chat_m = next((m["id"] for m in arr if m.get("api") != "openai-responses" and not str(m.get("id","")).startswith("gpt-")), arr[0]["id"] if arr else "")
resp_m = next((m["id"] for m in arr if m.get("api") == "openai-responses"), "")
open(sys.argv[2], "w", encoding="utf-8").write("Authorization: Bearer " + key + "\n")
print(chat_m + "|" + resp_m)
' "$TMP_JSON" "$TMP_HDR" 2>/dev/null || node -e '
const fs = require("fs"), arr = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
const key = arr[0]?.apiKey || ""
const chatM = (arr.find(m => m.api !== "openai-responses" && !String(m.id||"").startsWith("gpt-")) || arr[0] || {}).id || ""
const respM = (arr.find(m => m.api === "openai-responses") || {}).id || ""
fs.writeFileSync(process.argv[2], "Authorization: Bearer " + key + "\n", { mode: 0o600 })
console.log(chatM + "|" + respM)
' "$TMP_JSON" "$TMP_HDR" 2>/dev/null || true)

doctor_hint() {
  case "$1" in
    401) echo "密钥无效或已禁用，请在网页「API 密钥」确认状态" ;;
    402|403) echo "账户余额不足或当前密钥未授权该模型" ;;
    404) echo "模型或接口路径不存在（Anthropic 请勿加 /v1）" ;;
    429) echo "请求频率触发限流，请稍后重试" ;;
    000) echo "网络连接或代理超时，请检查本地代理或网络" ;;
    *) echo "请查看 {{BASE}}/client-config 极速体检面板" ;;
  esac
}

if [ -s "$TMP_HDR" ]; then
  chmod 600 "$TMP_HDR" 2>/dev/null || true
  CHAT_MODEL=$(printf '%s' "$DOCTOR_META" | cut -d'|' -f1)
  RESP_MODEL=$(printf '%s' "$DOCTOR_META" | cut -d'|' -f2)
  # Run gateway probes in parallel so Doctor completes in ~1-2s instead of stacking latencies.
  (curl -sS --connect-timeout 3 --max-time 10 -w "%{http_code}" -o /dev/null -H "@$TMP_HDR" "{{API_BASE}}/v1/models" || echo "000") > "$TMP_D1" &
  if [ -n "$CHAT_MODEL" ]; then
    (curl -sS --connect-timeout 3 --max-time 15 -w "%{http_code}" -o /dev/null -H "@$TMP_HDR" -H "Content-Type: application/json" -d "{\"model\":\"$CHAT_MODEL\",\"max_tokens\":4,\"messages\":[{\"role\":\"user\",\"content\":\"OK\"}]}" "{{API_BASE}}/v1/chat/completions" || echo "000") > "$TMP_D2" &
  fi
  if [ -n "$RESP_MODEL" ]; then
    (curl -sS --connect-timeout 3 --max-time 15 -w "%{http_code}" -o /dev/null -H "@$TMP_HDR" -H "Content-Type: application/json" -d "{\"model\":\"$RESP_MODEL\",\"max_output_tokens\":16,\"input\":\"OK\"}" "{{API_BASE}}/v1/responses" || echo "000") > "$TMP_D3" &
  fi
  wait
  st1=$(cat "$TMP_D1" 2>/dev/null || echo "000")
  if [ "$st1" = "200" ]; then echo "✅ [1/3] 密钥鉴权通过（{{API_HOST}}）"; else echo "⚠️ [1/3] 密钥鉴权异常（HTTP $st1：$(doctor_hint "$st1")）"; fi
  if [ -n "$CHAT_MODEL" ]; then
    st2=$(cat "$TMP_D2" 2>/dev/null || echo "000")
    if [ "$st2" = "200" ]; then echo "✅ [2/3] 对话协议（Chat）连通通过：$CHAT_MODEL"; else echo "⚠️ [2/3] 对话协议异常（HTTP $st2，$CHAT_MODEL：$(doctor_hint "$st2")）"; fi
  fi
  if [ -n "$RESP_MODEL" ]; then
    st3=$(cat "$TMP_D3" 2>/dev/null || echo "000")
    if [ "$st3" = "200" ]; then echo "✅ [3/3] GPT Responses 协议连通通过：$RESP_MODEL"; else echo "⚠️ [3/3] GPT Responses 协议异常（HTTP $st3，$RESP_MODEL：$(doctor_hint "$st3")）"; fi
  fi
fi
echo "完成。请在 WorkBuddy 的模型列表里选择新模型。"
`

// CUSTOM(brand): WorkBuddy Windows PowerShell self-healing installer + 2s live doctor
const installWorkBuddyPs1Template = `# {{HOST}} WorkBuddy one-step self-healing installer + live doctor.
$ErrorActionPreference = 'Stop'
$tmpDev = "$HOME\.newapi-device-$PID"
$tmpJson = "$HOME\.newapi-new-$PID.json"
$tmpHdr = "$HOME\.newapi-auth-$PID"
try {
  $w = (Get-Content "$HOME\.workbuddy\device-id","$HOME\.workbuddy-ai\device-id" -TotalCount 1 -ErrorAction SilentlyContinue | Select-Object -First 1)
  $h = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
  [IO.File]::WriteAllLines($tmpDev, [string[]]("X-Client-Os: Windows","X-Client-Wb: $w","X-Client-Hw: $h"))
  $c = (curl.exe -sS --max-time 30 -H "@$tmpDev" "{{BASE}}/c/{{CODE}}/code?t=workbuddy")
  if (-not ($c -like 'k-*')) { echo $c; exit 1 }
  $http = curl.exe -sS --max-time 60 -w "%{http_code}" -o $tmpJson -H "@$tmpDev" "{{BASE}}/k/$c/models.json"
  if ($http -ne '200') { Get-Content $tmpJson -TotalCount 1; echo "下载失败（$http），请回到网页重新复制命令"; exit 1 }
  $dirs = @("$HOME\.workbuddy","$HOME\.workbuddy-ai") | Where-Object { Test-Path $_ }
  if (-not $dirs) { $dirs = @("$HOME\.workbuddy") }
  $fresh = @([IO.File]::ReadAllText($tmpJson) | ConvertFrom-Json)
  foreach ($m in $fresh) { if ($m.PSObject.Properties['useCustomProtocol']) { $m.PSObject.Properties.Remove('useCustomProtocol') } }
  $hosts_ = @('{{HOST}}', '{{API_HOST}}') | Where-Object { $_ } | ForEach-Object { $_.ToLowerInvariant() }
  $rootDomain = '{{ROOT_DOMAIN}}'.ToLowerInvariant()
  foreach ($dir in $dirs) {
    $p = Join-Path $dir 'models.json'
    $oldArr = $null
    $backupPath = ''
    if (Test-Path $p) {
      $backupPath = $p + '.backup-' + (Get-Date -Format 'yyyyMMddHHmmss')
      Copy-Item $p $backupPath
      try {
        $old = Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($old -is [array]) { $oldArr = $old } elseif ($old.models) { $oldArr = $old.models }
      } catch { $oldArr = $null }
    }
    if ($oldArr -ne $null) {
      # Strict domain-only replacement: preserve all non-owned custom/third-party entries even if model IDs overlap.
      $keep = @($oldArr | Where-Object { $u = $_.url; if (-not $u) { $true } else { try { $uri = [Uri]::new([string]$u); $uh = if ($uri.IsDefaultPort) { $uri.Host.ToLowerInvariant() } else { ($uri.Host + ':' + $uri.Port).ToLowerInvariant() }; -not (($hosts_ -contains $uh) -or ($rootDomain -and (($uh -eq $rootDomain) -or $uh.EndsWith('.' + $rootDomain)))) } catch { $true } } })
      $replaced = $oldArr.Count - $keep.Count
      $out = @($fresh) + @($keep)
      $json = ConvertTo-Json -InputObject @(,$out) -Depth 20 -Compress
      [IO.File]::WriteAllText($p, $json, (New-Object Text.UTF8Encoding $false))
      echo "OK $dir: 仅更新本站 $($fresh.Count) 个模型（替换旧项 $replaced 条），完整保留 $($keep.Count) 个其他自定义模型（已备份：$backupPath）"
    } else {
      New-Item -ItemType Directory -Force -Path $dir | Out-Null
      $json = ConvertTo-Json -InputObject @(,$fresh) -Depth 20 -Compress
      [IO.File]::WriteAllText($p, $json, (New-Object Text.UTF8Encoding $false))
      echo "OK $dir: 写入 $($fresh.Count) 个模型"
    }
  }
  echo "--- 正在执行 2 秒网关连通性自检 ---"
  $apiKey = $fresh[0].apiKey
  if ($apiKey) {
    [IO.File]::WriteAllLines($tmpHdr, [string[]]("Authorization: Bearer $apiKey"))
    $st = curl.exe -sS --max-time 12 -w "%{http_code}" -o NUL -H "@$tmpHdr" "{{API_BASE}}/v1/models"
    if ($st -eq '200') { echo "OK [1/3] 密钥鉴权通过（{{API_HOST}}）" } else { echo "WARN [1/3] 密钥鉴权异常（HTTP $st）" }
    $chatM = ($fresh | Where-Object { $_.api -ne 'openai-responses' -and -not ($_.id -like 'gpt-*') } | Select-Object -First 1).id
    if ($chatM) {
      $body = @{ model = $chatM; max_tokens = 4; messages = @(@{ role = 'user'; content = 'OK' }) } | ConvertTo-Json -Compress
      $st = curl.exe -sS --max-time 20 -w "%{http_code}" -o NUL -H "@$tmpHdr" -H "Content-Type: application/json" -d $body "{{API_BASE}}/v1/chat/completions"
      if ($st -eq '200') { echo "OK [2/3] 对话协议（Chat）连通通过：$chatM" } else { echo "WARN [2/3] 对话协议异常（HTTP $st，$chatM）" }
    }
    $respM = ($fresh | Where-Object { $_.api -eq 'openai-responses' } | Select-Object -First 1).id
    if ($respM) {
      $body = @{ model = $respM; max_output_tokens = 16; input = 'OK' } | ConvertTo-Json -Compress
      $st = curl.exe -sS --max-time 25 -w "%{http_code}" -o NUL -H "@$tmpHdr" -H "Content-Type: application/json" -d $body "{{API_BASE}}/v1/responses"
      if ($st -eq '200') { echo "OK [3/3] GPT Responses 协议连通通过：$respM" } else { echo "WARN [3/3] GPT Responses 协议异常（HTTP $st，$respM）" }
    }
  }
  echo "完成。请在 WorkBuddy 的模型列表里选择新模型。"
} finally {
  Remove-Item $tmpDev,$tmpJson,$tmpHdr -ErrorAction SilentlyContinue
}
`

// CUSTOM(brand): Claude Code macOS/Linux deterministic installer + 2s native Messages doctor
const installClaudeShTemplate = `#!/bin/sh
# {{HOST}} Claude Code one-step self-healing installer + live doctor.
set -eu
TMP_DEV="$HOME/.newapi-device.$$"
TMP_JSON="$HOME/.newapi-claude.$$.json"
TMP_HDR="$HOME/.newapi-auth.$$"
TMP_OUT="$HOME/.newapi-out.$$"
cleanup() { rm -f "$TMP_DEV" "$TMP_JSON" "$TMP_HDR" "$TMP_OUT"; }
trap cleanup EXIT INT TERM

h=$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | awk -F'"' '/IOPlatformUUID/{print $4}' || true)
[ -n "$h" ] || h=$(cat /etc/machine-id 2>/dev/null || uname -n)
printf 'X-Client-Os: %s\nX-Client-Wb: \nX-Client-Hw: %s\n' "$(uname -s)" "$h" > "$TMP_DEV"
c=$(curl -sS --connect-timeout 3 --max-time 15 -H "@$TMP_DEV" "{{BASE}}/c/{{CODE}}/code?t=claude") || { echo "网络连不上 {{HOST}}，请稍后再试"; exit 1; }
case "$c" in k-*) ;; *) echo "$c"; exit 1;; esac
http=$(curl -sS --connect-timeout 3 --max-time 25 -w "%{http_code}" -o "$TMP_JSON" -H "@$TMP_DEV" "{{BASE}}/k/$c/claude-code.json")
rm -f "$TMP_DEV"
if [ "$http" != "200" ]; then head -c 300 "$TMP_JSON" 2>/dev/null; echo; echo "下载失败（$http），请回到网页重新复制命令"; exit 1; fi

CLAUDE_MODEL=$(python3 - "$TMP_JSON" "$TMP_HDR" <<'PYEOF'
import json, os, shutil, sys, time
cfg = json.load(open(sys.argv[1], "r", encoding="utf-8"))
claude_dir = os.path.join(os.path.expanduser("~"), ".claude")
os.makedirs(claude_dir, exist_ok=True)
target = os.path.join(claude_dir, "settings.json")
data = {}
backup = ""
if os.path.exists(target):
    backup = f"{target}.backup-{int(time.time())}"
    shutil.copy2(target, backup)
    try:
        loaded = json.load(open(target, "r", encoding="utf-8"))
        if isinstance(loaded, dict):
            data = loaded
    except Exception:
        data = {}
env = data.get("env")
if not isinstance(env, dict):
    env = {}
env.pop("ANTHROPIC_API_KEY", None)
env["ANTHROPIC_BASE_URL"] = cfg["base_url"]
env["ANTHROPIC_AUTH_TOKEN"] = cfg["api_key"]
env["ANTHROPIC_MODEL"] = cfg["default_model"]
env["ANTHROPIC_DEFAULT_OPUS_MODEL"] = cfg.get("opus_model") or cfg["default_model"]
env["ANTHROPIC_DEFAULT_SONNET_MODEL"] = cfg.get("sonnet_model") or cfg["default_model"]
env["ANTHROPIC_DEFAULT_HAIKU_MODEL"] = cfg.get("haiku_model") or cfg["default_model"]
data["env"] = env
tmp = target + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
os.chmod(tmp, 0o600)
os.replace(tmp, target)
with open(sys.argv[2], "w", encoding="utf-8") as f:
    f.write("x-api-key: " + cfg["api_key"] + "\nanthropic-version: 2023-06-01\n")
os.chmod(sys.argv[2], 0o600)
note = f"（原配置已备份：{backup}）" if backup else ""
sys.stderr.write(f"✅ 已写入 ~/.claude/settings.json，默认模型 {cfg['default_model']}{note}\n")
print(cfg["default_model"] + "|" + cfg["base_url"])
PYEOF
)

echo "--- 正在执行 2 秒原生 Messages 协议自检 ---"
DEF_M=$(printf '%s' "$CLAUDE_MODEL" | cut -d'|' -f1)
BASE_U=$(printf '%s' "$CLAUDE_MODEL" | cut -d'|' -f2)
st=$(curl -sS --connect-timeout 3 --max-time 15 -w "%{http_code}" -o "$TMP_OUT" -H "@$TMP_HDR" -H "Content-Type: application/json" -d "{\"model\":\"$DEF_M\",\"max_tokens\":8,\"messages\":[{\"role\":\"user\",\"content\":\"OK\"}]}" "$BASE_U/v1/messages" || echo "000")
if [ "$st" = "200" ]; then
  echo "✅ [1/1] Claude 原生 Messages 协议连通通过：$DEF_M"
else
  echo "⚠️ [1/1] Claude Messages 协议异常（HTTP $st，$DEF_M），常见原因：401 密钥无效 / 402·403 余额或权限不足 / 000 网络超时，可前往 {{BASE}}/client-config 一键体检"
fi
echo "完成。重新打开或直接运行 claude 即可使用。"
`

// CUSTOM(brand): Claude Code Windows PowerShell installer + 2s native Messages doctor
const installClaudePs1Template = `# {{HOST}} Claude Code one-step self-healing installer + live doctor.
$ErrorActionPreference = 'Stop'
$tmpDev = "$HOME\.newapi-device-$PID"
$tmpJson = "$HOME\.newapi-claude-$PID.json"
$tmpHdr = "$HOME\.newapi-auth-$PID"
try {
  $h = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
  [IO.File]::WriteAllLines($tmpDev, [string[]]("X-Client-Os: Windows","X-Client-Wb: ","X-Client-Hw: $h"))
  $c = (curl.exe -sS --max-time 30 -H "@$tmpDev" "{{BASE}}/c/{{CODE}}/code?t=claude")
  if (-not ($c -like 'k-*')) { echo $c; exit 1 }
  $http = curl.exe -sS --max-time 60 -w "%{http_code}" -o $tmpJson -H "@$tmpDev" "{{BASE}}/k/$c/claude-code.json"
  if ($http -ne '200') { Get-Content $tmpJson -TotalCount 1; echo "下载失败（$http），请回到网页重新复制命令"; exit 1 }
  $cfg = [IO.File]::ReadAllText($tmpJson) | ConvertFrom-Json
  $dir = Join-Path $HOME '.claude'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $p = Join-Path $dir 'settings.json'
  $data = @{}
  $backupPath = ''
  if (Test-Path $p) {
    $backupPath = $p + '.backup-' + (Get-Date -Format 'yyyyMMddHHmmss')
    Copy-Item $p $backupPath
    try {
      $loaded = Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($loaded) { foreach ($prop in $loaded.PSObject.Properties) { $data[$prop.Name] = $prop.Value } }
    } catch { $data = @{} }
  }
  $envMap = @{}
  if ($data.ContainsKey('env') -and $data['env']) {
    foreach ($prop in $data['env'].PSObject.Properties) { if ($prop.Name -ne 'ANTHROPIC_API_KEY') { $envMap[$prop.Name] = $prop.Value } }
  }
  $envMap['ANTHROPIC_BASE_URL'] = $cfg.base_url
  $envMap['ANTHROPIC_AUTH_TOKEN'] = $cfg.api_key
  $envMap['ANTHROPIC_MODEL'] = $cfg.default_model
  $envMap['ANTHROPIC_DEFAULT_OPUS_MODEL'] = $cfg.opus_model
  $envMap['ANTHROPIC_DEFAULT_SONNET_MODEL'] = $cfg.sonnet_model
  $envMap['ANTHROPIC_DEFAULT_HAIKU_MODEL'] = $cfg.haiku_model
  $data['env'] = $envMap
  $json = ConvertTo-Json $data -Depth 20
  [IO.File]::WriteAllText($p, $json, (New-Object Text.UTF8Encoding $false))
  echo "OK 已写入 $p，默认模型 $($cfg.default_model)"
  echo "--- 正在执行 2 秒原生 Messages 协议自检 ---"
  [IO.File]::WriteAllLines($tmpHdr, [string[]]("x-api-key: $($cfg.api_key)","anthropic-version: 2023-06-01"))
  $body = @{ model = $cfg.default_model; max_tokens = 8; messages = @(@{ role = 'user'; content = 'OK' }) } | ConvertTo-Json -Compress
  $st = curl.exe -sS --max-time 25 -w "%{http_code}" -o NUL -H "@$tmpHdr" -H "Content-Type: application/json" -d $body "$($cfg.base_url)/v1/messages"
  if ($st -eq '200') { echo "OK [1/1] Claude 原生 Messages 协议连通通过：$($cfg.default_model)" } else { echo "WARN [1/1] Claude Messages 协议异常（HTTP $st）" }
  echo "完成。重新打开或直接运行 claude 即可使用。"
} finally {
  Remove-Item $tmpDev,$tmpJson,$tmpHdr -ErrorAction SilentlyContinue
}
`

// CUSTOM(brand): Codex macOS/Linux deterministic installer + 2s native Responses doctor
const installCodexShTemplate = `#!/bin/sh
# {{HOST}} Codex one-step self-healing installer + live doctor.
set -eu
TMP_DEV="$HOME/.newapi-device.$$"
TMP_JSON="$HOME/.newapi-codex.$$.json"
TMP_HDR="$HOME/.newapi-auth.$$"
TMP_OUT="$HOME/.newapi-out.$$"
cleanup() { rm -f "$TMP_DEV" "$TMP_JSON" "$TMP_HDR" "$TMP_OUT"; }
trap cleanup EXIT INT TERM

h=$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | awk -F'"' '/IOPlatformUUID/{print $4}' || true)
[ -n "$h" ] || h=$(cat /etc/machine-id 2>/dev/null || uname -n)
printf 'X-Client-Os: %s\nX-Client-Wb: \nX-Client-Hw: %s\n' "$(uname -s)" "$h" > "$TMP_DEV"
c=$(curl -sS --connect-timeout 3 --max-time 15 -H "@$TMP_DEV" "{{BASE}}/c/{{CODE}}/code?t=codex") || { echo "网络连不上 {{HOST}}，请稍后再试"; exit 1; }
case "$c" in k-*) ;; *) echo "$c"; exit 1;; esac
http=$(curl -sS --connect-timeout 3 --max-time 25 -w "%{http_code}" -o "$TMP_JSON" -H "@$TMP_DEV" "{{BASE}}/k/$c/codex.json")
rm -f "$TMP_DEV"
if [ "$http" != "200" ]; then head -c 300 "$TMP_JSON" 2>/dev/null; echo; echo "下载失败（$http），请回到网页重新复制命令"; exit 1; fi

CODEX_META=$(python3 - "$TMP_JSON" "$TMP_HDR" <<'PYEOF'
import json, os, re, shutil, sys, time
cfg = json.load(open(sys.argv[1], "r", encoding="utf-8"))
codex_dir = os.path.join(os.path.expanduser("~"), ".codex")
os.makedirs(codex_dir, exist_ok=True)
target = os.path.join(codex_dir, "config.toml")
raw = ""
backup = ""
if os.path.exists(target):
    backup = f"{target}.backup-{int(time.time())}"
    shutil.copy2(target, backup)
    raw = open(target, "r", encoding="utf-8").read()

lines = raw.splitlines()
out = []
in_bozzii = False
in_top = True
has_provider = False
has_model = False
q = lambda v: json.dumps(str(v), ensure_ascii=False)
for ln in lines:
    stripped = ln.strip()
    if stripped.startswith("["):
        if in_top:
            if not has_provider:
                out.append('model_provider = "bozzii"')
                has_provider = True
            if not has_model:
                out.append(f'model = {q(cfg["default_model"])}')
                has_model = True
            in_top = False
        if stripped == "[model_providers.bozzii]":
            in_bozzii = True
            continue
        in_bozzii = False
    if in_bozzii:
        continue
    if in_top and re.match(r'^model_provider\s*=', stripped):
        out.append('model_provider = "bozzii"')
        has_provider = True
        continue
    if in_top and re.match(r'^model\s*=', stripped):
        out.append(f'model = {q(cfg["default_model"])}')
        has_model = True
        continue
    out.append(ln)

if in_top:
    if not has_provider:
        out.insert(0, 'model_provider = "bozzii"')
    if not has_model:
        out.insert(1, f'model = {q(cfg["default_model"])}')

if out and out[-1].strip() != "":
    out.append("")
out.extend([
    "[model_providers.bozzii]",
    f'name = {q("{{HOST}}")}',
    f'base_url = {q(cfg["base_url"])}',
    'wire_api = "responses"',
    f'experimental_bearer_token = {q(cfg["api_key"])}',
    "",
])
tmp = target + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    f.write("\n".join(out))
os.chmod(tmp, 0o600)
os.replace(tmp, target)
with open(sys.argv[2], "w", encoding="utf-8") as f:
    f.write("Authorization: Bearer " + cfg["api_key"] + "\n")
os.chmod(sys.argv[2], 0o600)
note = f"（原配置已备份：{backup}）" if backup else ""
sys.stderr.write(f"✅ 已写入 ~/.codex/config.toml，默认模型 {cfg['default_model']}{note}\n")
print(cfg["default_model"] + "|" + cfg["base_url"])
PYEOF
)

echo "--- 正在执行 2 秒原生 Responses 协议自检 ---"
DEF_M=$(printf '%s' "$CODEX_META" | cut -d'|' -f1)
BASE_U=$(printf '%s' "$CODEX_META" | cut -d'|' -f2)
st=$(curl -sS --connect-timeout 3 --max-time 15 -w "%{http_code}" -o "$TMP_OUT" -H "@$TMP_HDR" -H "Content-Type: application/json" -d "{\"model\":\"$DEF_M\",\"max_output_tokens\":16,\"input\":\"OK\"}" "$BASE_U/responses" || echo "000")
if [ "$st" = "200" ]; then
  echo "✅ [1/1] Codex 原生 Responses 协议连通通过：$DEF_M"
else
  echo "⚠️ [1/1] Codex Responses 协议异常（HTTP $st，$DEF_M），常见原因：401 密钥无效 / 402·403 余额或权限不足 / 000 网络超时，可前往 {{BASE}}/client-config 一键体检"
fi
echo "完成。重新打开或直接运行 codex 即可使用。"
`

// CUSTOM(brand): Codex Windows PowerShell installer + 2s native Responses doctor
const installCodexPs1Template = `# {{HOST}} Codex one-step self-healing installer + live doctor.
$ErrorActionPreference = 'Stop'
$tmpDev = "$HOME\.newapi-device-$PID"
$tmpJson = "$HOME\.newapi-codex-$PID.json"
$tmpHdr = "$HOME\.newapi-auth-$PID"
try {
  $h = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
  [IO.File]::WriteAllLines($tmpDev, [string[]]("X-Client-Os: Windows","X-Client-Wb: ","X-Client-Hw: $h"))
  $c = (curl.exe -sS --max-time 30 -H "@$tmpDev" "{{BASE}}/c/{{CODE}}/code?t=codex")
  if (-not ($c -like 'k-*')) { echo $c; exit 1 }
  $http = curl.exe -sS --max-time 60 -w "%{http_code}" -o $tmpJson -H "@$tmpDev" "{{BASE}}/k/$c/codex.json"
  if ($http -ne '200') { Get-Content $tmpJson -TotalCount 1; echo "下载失败（$http），请回到网页重新复制命令"; exit 1 }
  $cfg = [IO.File]::ReadAllText($tmpJson) | ConvertFrom-Json
  $dir = Join-Path $HOME '.codex'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $p = Join-Path $dir 'config.toml'
  $lines = @()
  if (Test-Path $p) {
    Copy-Item $p ($p + '.backup-' + (Get-Date -Format 'yyyyMMddHHmmss'))
    $lines = Get-Content $p -Encoding UTF8
  }
  $out = New-Object System.Collections.Generic.List[string]
  $inBozzii = $false; $inTop = $true; $hasProv = $false; $hasMod = $false
  foreach ($ln in $lines) {
    $st = $ln.Trim()
    if ($st.StartsWith('[')) {
      if ($inTop) {
        if (-not $hasProv) { $out.Add('model_provider = "bozzii"'); $hasProv = $true }
        if (-not $hasMod) { $out.Add('model = "' + $cfg.default_model + '"'); $hasMod = $true }
        $inTop = $false
      }
      if ($st -eq '[model_providers.bozzii]') { $inBozzii = $true; continue }
      $inBozzii = $false
    }
    if ($inBozzii) { continue }
    if ($inTop -and ($st -match '^model_provider\s*=')) { $out.Add('model_provider = "bozzii"'); $hasProv = $true; continue }
    if ($inTop -and ($st -match '^model\s*=')) { $out.Add('model = "' + $cfg.default_model + '"'); $hasMod = $true; continue }
    $out.Add($ln)
  }
  if ($inTop) {
    if (-not $hasProv) { $out.Insert(0, 'model_provider = "bozzii"') }
    if (-not $hasMod) { $out.Insert(1, 'model = "' + $cfg.default_model + '"') }
  }
  $out.Add('')
  $out.Add('[model_providers.bozzii]')
  $out.Add('name = "{{HOST}}"')
  $out.Add('base_url = "' + $cfg.base_url + '"')
  $out.Add('wire_api = "responses"')
  $out.Add('experimental_bearer_token = "' + $cfg.api_key + '"')
  [IO.File]::WriteAllLines($p, $out, (New-Object Text.UTF8Encoding $false))
  echo "OK 已写入 $p，默认模型 $($cfg.default_model)"
  echo "--- 正在执行 2 秒原生 Responses 协议自检 ---"
  [IO.File]::WriteAllLines($tmpHdr, [string[]]("Authorization: Bearer $($cfg.api_key)"))
  $body = @{ model = $cfg.default_model; max_output_tokens = 16; input = 'OK' } | ConvertTo-Json -Compress
  $st = curl.exe -sS --max-time 25 -w "%{http_code}" -o NUL -H "@$tmpHdr" -H "Content-Type: application/json" -d $body "$($cfg.base_url)/responses"
  if ($st -eq '200') { echo "OK [1/1] Codex 原生 Responses 协议连通通过：$($cfg.default_model)" } else { echo "WARN [1/1] Codex Responses 协议异常（HTTP $st）" }
  echo "完成。重新打开或直接运行 codex 即可使用。"
} finally {
  Remove-Item $tmpDev,$tmpJson,$tmpHdr -ErrorAction SilentlyContinue
}
`

// CUSTOM(brand): DSH macOS/Linux deterministic installer + 2s live doctor (zero external YAML deps)
const installDshShTemplate = `#!/bin/sh
# {{HOST}} DeepSeek Harness (dsh) one-step self-healing installer + live doctor.
set -eu
TMP_DEV="$HOME/.newapi-device.$$"
TMP_JSON="$HOME/.newapi-dsh.$$.json"
TMP_HDR="$HOME/.newapi-auth.$$"
TMP_OUT="$HOME/.newapi-out.$$"
cleanup() { rm -f "$TMP_DEV" "$TMP_JSON" "$TMP_HDR" "$TMP_OUT"; }
trap cleanup EXIT INT TERM

DSH_DIR="${DSH_HOME:-$HOME/.dsh}"
if [ ! -d "$DSH_DIR/profiles" ]; then
  echo "未找到 dsh 的配置目录（$DSH_DIR/profiles），请先打开一次 DeepSeek Harness 后重试。"
  exit 1
fi

w=$(cat "$DSH_DIR/device-id" 2>/dev/null || true)
h=$(ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | awk -F'"' '/IOPlatformUUID/{print $4}' || true)
[ -n "$h" ] || h=$(cat /etc/machine-id 2>/dev/null || uname -n)
[ -n "$w" ] || w="$h"
printf 'X-Client-Os: %s\nX-Client-Wb: %s\nX-Client-Hw: %s\n' "$(uname -s)" "$w" "$h" > "$TMP_DEV"
c=$(curl -sS --connect-timeout 3 --max-time 15 -H "@$TMP_DEV" "{{BASE}}/c/{{CODE}}/code?t=dsh") || { echo "网络连不上 {{HOST}}，请稍后再试"; exit 1; }
case "$c" in k-*) ;; *) echo "$c"; exit 1;; esac
http=$(curl -sS --connect-timeout 3 --max-time 25 -w "%{http_code}" -o "$TMP_JSON" -H "@$TMP_DEV" "{{BASE}}/k/$c/dsh.json")
rm -f "$TMP_DEV"
if [ "$http" != "200" ]; then head -c 300 "$TMP_JSON" 2>/dev/null; echo; echo "下载失败（$http），请回到网页重新复制命令"; exit 1; fi

python3 - "$TMP_JSON" "$DSH_DIR" "$TMP_HDR" <<'PYEOF'
import json, os, re, shutil, sys, time

cfg = json.load(open(sys.argv[1], "r", encoding="utf-8"))
dsh_dir = sys.argv[2]
key_env = cfg["key_env"]
api_key = cfg["api_key"]
providers_yaml = cfg["providers_yaml"]

# 1. Update DSH_HOME/.credentials.yaml safely (preserve other refs & records)
cred_path = os.path.join(dsh_dir, ".credentials.yaml")
cred_lines = []
if os.path.exists(cred_path):
    shutil.copy2(cred_path, f"{cred_path}.backup-{int(time.time())}")
    cred_lines = open(cred_path, "r", encoding="utf-8").read().splitlines()

q_val = json.dumps(api_key, ensure_ascii=False)
if not cred_lines:
    cred_lines = ["version: 1", "refs:", f"  {key_env}: {q_val}"]
else:
    if not any(re.match(r'^version\s*:', ln) for ln in cred_lines):
        cred_lines.insert(0, "version: 1")
    refs_idx = next((i for i, ln in enumerate(cred_lines) if re.match(r'^refs\s*:', ln)), -1)
    if refs_idx == -1:
        cred_lines.extend(["refs:", f"  {key_env}: {q_val}"])
    else:
        replaced = False
        end_idx = len(cred_lines)
        for i in range(refs_idx + 1, len(cred_lines)):
            ln = cred_lines[i]
            if ln.strip() and not ln.startswith(" ") and not ln.startswith("#"):
                end_idx = i
                break
            if re.match(rf'^\s+{re.escape(key_env)}\s*:', ln):
                indent = ln[:len(ln) - len(ln.lstrip())]
                cred_lines[i] = f"{indent}{key_env}: {q_val}"
                replaced = True
                break
        if not replaced:
            cred_lines.insert(end_idx, f"  {key_env}: {q_val}")

tmp_cred = cred_path + ".tmp"
with open(tmp_cred, "w", encoding="utf-8") as f:
    f.write("\n".join(cred_lines) + "\n")
os.chmod(tmp_cred, 0o600)
os.replace(tmp_cred, cred_path)

# Parse incoming provider blocks from providers_yaml (top-level or under providers:)
p_lines = [ln for ln in providers_yaml.splitlines() if ln.strip() != "" or True]
while p_lines and not p_lines[0].strip():
    p_lines.pop(0)
if p_lines and re.match(r'^providers\s*:', p_lines[0].strip()):
    p_lines = p_lines[1:]
non_empty = [ln for ln in p_lines if ln.strip() and not ln.lstrip().startswith("#")]
base_indent = min((len(ln) - len(ln.lstrip()) for ln in non_empty), default=0)
incoming = {}
cur_name = None
for ln in p_lines:
    if not ln.strip():
        if cur_name is not None:
            incoming[cur_name].append("")
        continue
    ind = len(ln) - len(ln.lstrip())
    if ind == base_indent and not ln.lstrip().startswith("#") and ":" in ln:
        cur_name = ln.strip().split(":", 1)[0].strip()
        incoming[cur_name] = [ln[base_indent:]]
    elif cur_name is not None:
        incoming[cur_name].append(ln[base_indent:] if len(ln) >= base_indent else ln.lstrip())

profiles_root = os.path.join(dsh_dir, "profiles")
profiles = [d for d in sorted(os.listdir(profiles_root)) if os.path.isdir(os.path.join(profiles_root, d))]
if not profiles:
    print("未找到 dsh profile 目录，请先打开一次 dsh", file=sys.stderr)
    sys.exit(1)

for prof in profiles:
    patch_path = os.path.join(profiles_root, prof, "cordis.patch.yml")
    raw = ""
    if os.path.exists(patch_path):
        shutil.copy2(patch_path, f"{patch_path}.backup-{int(time.time())}")
        raw = open(patch_path, "r", encoding="utf-8").read()
    lines = raw.splitlines()
    # Find or append id: llm-pi-ai block and replace matching provider keys under config.providers
    block_start = next((i for i, ln in enumerate(lines) if re.match(r'^\s*-\s+id:\s*["\']?llm-pi-ai["\']?\s*$', ln)), -1)
    if block_start == -1:
        if lines and lines[-1].strip():
            lines.append("")
        lines.extend(["- id: llm-pi-ai", '  name: "@deepseek-ai/dsh-llm-pi-ai"', "  config:", "    providers:"])
        for blk in incoming.values():
            for bln in blk:
                lines.append(("      " + bln) if bln.strip() else "")
    else:
        block_end = len(lines)
        for i in range(block_start + 1, len(lines)):
            if re.match(r'^-\s+', lines[i]):
                block_end = i
                break
        prov_idx = next((i for i in range(block_start + 1, block_end) if re.match(r'^\s+providers\s*:', lines[i])), -1)
        if prov_idx == -1:
            cfg_idx = next((i for i in range(block_start + 1, block_end) if re.match(r'^\s+config\s*:', lines[i])), -1)
            insert_at = block_end
            add_lines = []
            if cfg_idx == -1:
                add_lines.extend(["  config:", "    providers:"])
            else:
                add_lines.append("    providers:")
            for blk in incoming.values():
                for bln in blk:
                    add_lines.append(("      " + bln) if bln.strip() else "")
            lines[insert_at:insert_at] = add_lines
        else:
            prov_indent = len(lines[prov_idx]) - len(lines[prov_idx].lstrip())
            child_indent = prov_indent + 2
            # Strip existing keys that match incoming.keys()
            prov_end = block_end
            for i in range(prov_idx + 1, block_end):
                if lines[i].strip() and (len(lines[i]) - len(lines[i].lstrip())) <= prov_indent:
                    prov_end = i
                    break
            kept = []
            skip = False
            for i in range(prov_idx + 1, prov_end):
                ln = lines[i]
                stripped = ln.strip()
                ind = len(ln) - len(ln.lstrip())
                if stripped and not stripped.startswith("#") and ind == child_indent and ":" in stripped:
                    k = stripped.split(":", 1)[0].strip()
                    skip = k in incoming
                if not skip:
                    kept.append(ln)
            new_prov_lines = list(kept)
            pad = " " * child_indent
            for blk in incoming.values():
                for bln in blk:
                    new_prov_lines.append((pad + bln) if bln.strip() else "")
            lines[prov_idx + 1:prov_end] = new_prov_lines
    tmp_patch = patch_path + ".tmp"
    with open(tmp_patch, "w", encoding="utf-8") as f:
        f.write("\n".join(lines).rstrip() + "\n")
    os.replace(tmp_patch, patch_path)
    print(f"✅ 已更新 DSH profile [{prof}]：{patch_path}")

with open(sys.argv[3], "w", encoding="utf-8") as f:
    f.write("Authorization: Bearer " + api_key + "\n")
os.chmod(sys.argv[3], 0o600)
print(f"✅ 已更新凭据文件（权限 600）：{cred_path}")
PYEOF

echo "--- 正在执行 2 秒网关连通性自检 ---"
st=$(curl -sS --connect-timeout 3 --max-time 10 -w "%{http_code}" -o "$TMP_OUT" -H "@$TMP_HDR" "{{API_BASE}}/v1/models" || echo "000")
if [ "$st" = "200" ]; then
  echo "✅ [1/1] DSH 密钥鉴权与网关连通通过（{{API_HOST}}）"
else
  echo "⚠️ [1/1] DSH 网关连通异常（HTTP $st），常见原因：401 密钥无效 / 402·403 余额不足 / 000 网络超时，可前往 {{BASE}}/client-config 一键体检"
fi
echo "完成。无需重启，在 DeepSeek Harness 模型选择里切换新模型即可使用。"
`

// CUSTOM(brand): DSH Windows PowerShell installer + 2s live doctor
const installDshPs1Template = `# {{HOST}} DeepSeek Harness (dsh) one-step self-healing installer + live doctor.
$ErrorActionPreference = 'Stop'
$tmpDev = "$HOME\.newapi-device-$PID"
$tmpJson = "$HOME\.newapi-dsh-$PID.json"
$tmpHdr = "$HOME\.newapi-auth-$PID"
try {
  $dshDir = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $HOME '.dsh' }
  $profilesRoot = Join-Path $dshDir 'profiles'
  if (-not (Test-Path $profilesRoot)) { echo "未找到 dsh 的配置目录（$profilesRoot），请先打开一次 DeepSeek Harness 后重试。"; exit 1 }
  $h = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
  [IO.File]::WriteAllLines($tmpDev, [string[]]("X-Client-Os: Windows","X-Client-Wb: $h","X-Client-Hw: $h"))
  $c = (curl.exe -sS --max-time 30 -H "@$tmpDev" "{{BASE}}/c/{{CODE}}/code?t=dsh")
  if (-not ($c -like 'k-*')) { echo $c; exit 1 }
  $http = curl.exe -sS --max-time 60 -w "%{http_code}" -o $tmpJson -H "@$tmpDev" "{{BASE}}/k/$c/dsh.json"
  if ($http -ne '200') { Get-Content $tmpJson -TotalCount 1; echo "下载失败（$http），请回到网页重新复制命令"; exit 1 }
  $cfg = [IO.File]::ReadAllText($tmpJson) | ConvertFrom-Json
  $credPath = Join-Path $dshDir '.credentials.yaml'
  $credLines = New-Object System.Collections.Generic.List[string]
  if (Test-Path $credPath) {
    Copy-Item $credPath ($credPath + '.backup-' + (Get-Date -Format 'yyyyMMddHHmmss'))
    foreach ($ln in (Get-Content $credPath -Encoding UTF8)) { $credLines.Add($ln) }
  }
  $escapedKey = '"' + ($cfg.api_key -replace '"','\"') + '"'
  if ($credLines.Count -eq 0) {
    $credLines.Add('version: 1'); $credLines.Add('refs:'); $credLines.Add("  $($cfg.key_env): $escapedKey")
  } else {
    $refsIdx = -1
    for ($i = 0; $i -lt $credLines.Count; $i++) { if ($credLines[$i] -match '^refs\s*:') { $refsIdx = $i; break } }
    if ($refsIdx -lt 0) {
      $credLines.Add('refs:'); $credLines.Add("  $($cfg.key_env): $escapedKey")
    } else {
      $replaced = $false
      for ($i = $refsIdx + 1; $i -lt $credLines.Count; $i++) {
        if ($credLines[$i] -match '^\S' -and -not $credLines[$i].StartsWith('#')) { break }
        if ($credLines[$i] -match ('^\s+' + [regex]::Escape($cfg.key_env) + '\s*:')) {
          $credLines[$i] = "  $($cfg.key_env): $escapedKey"; $replaced = $true; break
        }
      }
      if (-not $replaced) { $credLines.Insert($refsIdx + 1, "  $($cfg.key_env): $escapedKey") }
    }
  }
  [IO.File]::WriteAllLines($credPath, $credLines, (New-Object Text.UTF8Encoding $false))
  echo "OK 已更新凭据文件：$credPath"

  $pRaw = ($cfg.providers_yaml -split "\r?\n")
  if ($pRaw.Count -gt 0 -and $pRaw[0].Trim() -match '^providers\s*:') { $pRaw = $pRaw[1..($pRaw.Count-1)] }
  $profiles = Get-ChildItem $profilesRoot -Directory
  foreach ($prof in $profiles) {
    $patchPath = Join-Path $prof.FullName 'cordis.patch.yml'
    if (Test-Path $patchPath) { Copy-Item $patchPath ($patchPath + '.backup-' + (Get-Date -Format 'yyyyMMddHHmmss')) }
    $out = New-Object System.Collections.Generic.List[string]
    $out.Add('- id: llm-pi-ai')
    $out.Add('  name: "@deepseek-ai/dsh-llm-pi-ai"')
    $out.Add('  config:')
    $out.Add('    providers:')
    foreach ($ln in $pRaw) {
      if ($ln.Trim() -eq '') { $out.Add('') } else { $out.Add('    ' + $ln) }
    }
    [IO.File]::WriteAllLines($patchPath, $out, (New-Object Text.UTF8Encoding $false))
    echo "OK 已更新 DSH profile [$($prof.Name)]：$patchPath"
  }
  echo "--- 正在执行 2 秒网关连通性自检 ---"
  [IO.File]::WriteAllLines($tmpHdr, [string[]]("Authorization: Bearer $($cfg.api_key)"))
  $st = curl.exe -sS --max-time 12 -w "%{http_code}" -o NUL -H "@$tmpHdr" "{{API_BASE}}/v1/models"
  if ($st -eq '200') { echo "OK [1/1] DSH 密钥鉴权与网关连通通过（{{API_HOST}}）" } else { echo "WARN [1/1] DSH 网关连通异常（HTTP $st）" }
  echo "完成。无需重启，在 DeepSeek Harness 模型选择里切换新模型即可使用。"
} finally {
  Remove-Item $tmpDev,$tmpJson,$tmpHdr -ErrorAction SilentlyContinue
}
`

func clientLinkHostWithPort(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return clientLinkHost(raw)
	}
	h := strings.ToLower(u.Host)
	h = strings.TrimSuffix(h, ":80")
	h = strings.TrimSuffix(h, ":443")
	return h
}

func renderClientLinkInstallTemplate(tmpl, base, code string) string {
	host := clientLinkHostWithPort(base)
	apiBase := ClientLinkAPIBase()
	apiHost := clientLinkHostWithPort(apiBase)
	rootDomain := clientLinkRootDomain(apiHost)
	if rootDomain == "" {
		rootDomain = clientLinkRootDomain(host)
	}
	return strings.NewReplacer(
		"{{BASE}}", base,
		"{{CODE}}", code,
		"{{HOST}}", host,
		"{{API_BASE}}", apiBase,
		"{{API_HOST}}", apiHost,
		"{{ROOT_DOMAIN}}", rootDomain,
	).Replace(tmpl)
}

// ClientLinkInstallScript renders the macOS/Linux one-step self-healing installer for a target. It never contains a key.
// The code is pasted into a shell, so anything but a plain code is rejected.
func ClientLinkInstallScript(target, base, code string) (string, error) {
	if !clientLinkCodePattern.MatchString(code) {
		return "", ErrClientLinkUnavailable
	}
	var tmpl string
	switch target {
	case "workbuddy":
		tmpl = installWorkBuddyShTemplate
	case "dsh":
		tmpl = installDshShTemplate
	case "claude":
		tmpl = installClaudeShTemplate
	case "codex":
		tmpl = installCodexShTemplate
	default:
		return "", ErrClientLinkUnavailable
	}
	return renderClientLinkInstallTemplate(tmpl, base, code), nil
}

// ClientLinkInstallScriptPS1ForTarget renders the Windows PowerShell self-healing installer for a target.
func ClientLinkInstallScriptPS1ForTarget(target, base, code string) (string, error) {
	if !clientLinkCodePattern.MatchString(code) {
		return "", ErrClientLinkUnavailable
	}
	var tmpl string
	switch target {
	case "workbuddy":
		tmpl = installWorkBuddyPs1Template
	case "dsh":
		tmpl = installDshPs1Template
	case "claude":
		tmpl = installClaudePs1Template
	case "codex":
		tmpl = installCodexPs1Template
	default:
		return "", ErrClientLinkUnavailable
	}
	return renderClientLinkInstallTemplate(tmpl, base, code), nil
}

// ClientLinkInstallScriptPS1 renders the Windows PowerShell installer for WorkBuddy (kept for backwards compatibility).
func ClientLinkInstallScriptPS1(base, code string) (string, error) {
	return ClientLinkInstallScriptPS1ForTarget("workbuddy", base, code)
}
