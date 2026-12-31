// ikuuu 每日自动签到脚本（Loon 用）
// 两种运行模式共用一个文件：
//  1. http-request 模式：打开 ikuuu.top 的用户中心时抓取登录 Cookie，
//     只有插件里的“手动抓取 Cookie”开关打开时才抓，平时关着就什么都不做
//  2. cron 模式：每天定时用之前保存的 Cookie 请求签到接口，
//     并按插件开关通知结果和剩余流量
// 签到接口：POST https://ikuuu.top/user/checkin（SSPanel 通用接口）
// 剩余流量：签到后从用户中心页面 https://ikuuu.top/user 直接读取最新值
// 注意：这个站把整页 HTML 用 Base64 包在 originBody 变量里发过来
// （浏览器里由 JS 解码后 document.write 渲染），直接在原始 HTML 里
// 是找不到“流量”二字的，必须先解开 Base64 再解析，否则永远读取失败。
// 流量读不到时，通知里会附带一段调试信息（版本号、页面状态、长度、
// 是否解过码、“流量”在正文/代码里还是没有、附近片段），用来定位页面结构问题。
var VERSION = "2026-12-31-traffic-retry";
//
// 插件开关（插件 [Argument] 里设置，脚本通过 $argument 收到）：
//  notify_result  是否通知签到结果（默认开）
//  notify_traffic 是否在通知里附带剩余流量（默认开）
//  capture_cookie 是否手动抓取 Cookie（默认关，需要时打开，抓到后关掉）
// 签到不强制直连，跟随 Loon 规则走。

var COOKIE_KEY = "ikuuu_cookie";
var CHECKIN_URL = "https://ikuuu.top/user/checkin";
var USER_URL = "https://ikuuu.top/user";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 开关解析 ----------
function getOptions() {
  var opts = { notify_result: true, notify_traffic: true, capture_cookie: false, node: "节点选择" };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      // 插件参数列表：{notify_result: true, notify_traffic: true, capture_cookie: false}
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.notify_traffic === "boolean") opts.notify_traffic = arg.notify_traffic;
      if (typeof arg.capture_cookie === "boolean") opts.capture_cookie = arg.capture_cookie;
      // 兼容字符串形式的 "true"/"false"
      if (typeof arg.notify_result === "string") opts.notify_result = arg.notify_result !== "false";
      if (typeof arg.notify_traffic === "string") opts.notify_traffic = arg.notify_traffic !== "false";
      if (typeof arg.capture_cookie === "string") opts.capture_cookie = arg.capture_cookie !== "false";

      if (typeof arg.node === "string" && arg.node) opts.node = arg.node;
    } else if (typeof arg === "string" && arg) {
      // 兼容字符串参数："notify_result=true&notify_traffic=true&capture_cookie=false" 或 JSON
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.notify_result === "boolean") opts.notify_result = obj.notify_result;
          if (typeof obj.notify_traffic === "boolean") opts.notify_traffic = obj.notify_traffic;
          if (typeof obj.capture_cookie === "boolean") opts.capture_cookie = obj.capture_cookie;
        }
      } catch (e) {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length === 2) {
            var v = kv[1] === "true" || kv[1] === "1";
            if (kv[0] === "notify_result") opts.notify_result = v;
            if (kv[0] === "notify_traffic") opts.notify_traffic = v;
            if (kv[0] === "capture_cookie") opts.capture_cookie = v;
          }
        }
      }
    }
  } catch (e) {}
  return opts;
}

// ---------- 流量单位换算（统一按 MB 算） ----------
function toMB(value, unit) {
  var v = parseFloat(value);
  if (isNaN(v)) return null;
  unit = (unit || "MB").toUpperCase();
  if (unit === "TB") return v * 1024 * 1024;
  if (unit === "GB") return v * 1024;
  if (unit === "KB") return v / 1024;
  if (unit === "B") return v / (1024 * 1024);
  return v; // MB
}

function formatMB(mb) {
  if (mb == null || isNaN(mb)) return null;
  if (mb >= 1024) return (mb / 1024).toFixed(2) + " GB";
  if (mb >= 1) return Math.round(mb) + " MB";
  return Math.round(mb * 1024) + " KB";
}

function parseTrafficText(text) {
  if (!text) return null;
  var m = String(text).match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB|B)/i);
  return m ? toMB(m[1], m[2]) : null;
}

// Base64 解码成 UTF-8 字符串（纯手写，不依赖 atob，Loon 里不一定有）
function b64ToUtf8(b64) {
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var bytes = [];
  var buf = 0, bits = 0;
  for (var i = 0; i < b64.length; i++) {
    var c = b64.charAt(i);
    if (c === "=") break;
    var v = chars.indexOf(c);
    if (v === -1) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) { bits -= 8; bytes.push((buf >> bits) & 0xFF); }
  }
  var out = "";
  for (var j = 0; j < bytes.length; j++) {
    var b = bytes[j];
    if (b < 0x80) out += String.fromCharCode(b);
    else if ((b & 0xE0) === 0xC0) out += String.fromCharCode(((b & 0x1F) << 6) | (bytes[++j] & 0x3F));
    else if ((b & 0xF0) === 0xE0) out += String.fromCharCode(((b & 0x0F) << 12) | ((bytes[++j] & 0x3F) << 6) | (bytes[++j] & 0x3F));
    else if ((b & 0xF8) === 0xF0) {
      var cp = ((b & 0x07) << 18) | ((bytes[++j] & 0x3F) << 12) | ((bytes[++j] & 0x3F) << 6) | (bytes[++j] & 0x3F);
      cp -= 0x10000;
      out += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
    }
  }
  return out;
}

// 站点把整页包在 originBody 的 Base64 里，先解开再解析；
// 不是这种包法就原样返回，保证普通页面也不受影响
function unwrapPage(html) {
  if (!html) return html;
  var m = String(html).match(/originBody\s*=\s*"([A-Za-z0-9+/=\s]+)"/);
  if (!m) return html;
  try {
    var decoded = b64ToUtf8(m[1].replace(/\s+/g, ""));
    if (decoded && decoded.length > 50 && decoded.indexOf("<") !== -1) return decoded;
  } catch (e) {}
  return html;
}

// 从用户中心页面 HTML 里找剩余流量（MB），找不到返回 null
// 兼容几种 SSPanel 主题的写法，按顺序尝试
function parseTrafficFromPage(html) {
  if (!html) return null;
  var m, v;
  // 1. editXY 类主题：["Unused_Traffic", "12.34 GB"]
  m = html.match(/\["Unused_Traffic",\s*"([^"]+)"\]/);
  if (m) { v = parseTrafficText(m[1]); if (v != null) return v; }
  // 2. JSON 形式："Unused_Traffic": "12.34 GB"
  m = html.match(/"Unused_Traffic"\s*:\s*"([^"]+)"/);
  if (m) { v = parseTrafficText(m[1]); if (v != null) return v; }
  // 3. 「剩余流量」字样后面最近的数字+单位（中间可能隔着 HTML 标签）
  m = html.match(/剩余流量[\s\S]{0,300}?(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)/);
  if (m) return toMB(m[1], m[2]);
  // 4. 数字+单位后面跟着「剩余」
  m = html.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)\s*剩余/);
  if (m) return toMB(m[1], m[2]);
  // 5. 兜底：「剩余」后面最近的数字+单位
  m = html.match(/剩余[\s\S]{0,100}?(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)/);
  if (m) return toMB(m[1], m[2]);
  // 6. 纯文本兜底：去掉 script/style 和所有 HTML 标签后再匹配。
  //    数字和单位被标签隔开时（比如 12.34 和 GB 在两个 span 里），
  //    上面的规则在原始 HTML 上匹配不到，去标签后就能找到。
  var text = html.replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ");
  // 6a. 剩余流量/未使用流量/可用流量/流量剩余/剩余可用 + 数字+单位
  m = text.match(/(剩余流量|未使用流量|可用流量|流量剩余|剩余可用)[^0-9]{0,20}?(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)/);
  if (m) return toMB(m[2], m[3]);
  // 6b. 数字+单位 + 剩余
  m = text.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)\s*剩余/);
  if (m) return toMB(m[1], m[2]);
  // 6c. Unused_Traffic 在纯文本里
  m = text.match(/Unused_Traffic[^0-9]{0,20}?(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)/i);
  if (m) return toMB(m[1], m[2]);
  return null;
}

// ---------- http-request 模式：手动抓 Cookie ----------
// 只有“手动抓取 Cookie”开关打开时才抓，平时关着就什么都不做，直接放行
var opts = getOptions();
if (typeof $request !== "undefined" && $request && $request.headers) {
  if (opts.capture_cookie) {
    var headers = $request.headers;
    var cookie = headers["Cookie"] || headers["cookie"] || "";
    if (cookie) {
      $persistentStore.write(cookie, COOKIE_KEY);
      $notification.post("ikuuu 签到", "Cookie 获取成功", "已保存登录状态，每天 8:00 自动签到，记得把手动抓取 Cookie 开关关掉。");
    }
  }
  $done({});
} else {
  // ---------- cron 模式：签到，直接用之前保存的 Cookie ----------
  var savedCookie = $persistentStore.read(COOKIE_KEY);

  if (!savedCookie) {
    $notification.post("ikuuu 签到", "签到失败", "没有找到登录 Cookie，请打开插件里的手动抓取 Cookie 开关，再打开一次 ikuuu.top 抓取。");
    $done();
  } else {
    var baseHeaders = {
      "Cookie": savedCookie,
      "User-Agent": UA,
      "Referer": USER_URL,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    };

    // 读一次用户中心页面，返回 {mb, debug}：mb 是剩余流量（MB），
    // 读不到时 debug 带一段页面诊断信息，成功时 debug 为 null；跟随 Loon 规则走
    var usedRoute = opts.node;
    function fetchTraffic(callback, attempt) {
      attempt = attempt || 1;
      var route = attempt % 2 === 1 ? usedRoute : (usedRoute === "DIRECT" ? "节点选择" : "DIRECT");
      var reqOpts = { url: USER_URL, headers: baseHeaders, node: route, timeout: 20000 };
      $httpClient.get(reqOpts, function (error, response, data) {
        if (error || !data) {
          if (attempt < 4) { setTimeout(function () { fetchTraffic(callback, attempt + 1); }, 3000); return; }
          callback({ mb: null, debug: "调试 v" + VERSION + " 页面请求失败" + (error ? "（" + error + "）" : "") });
          return;
        }
        var status = (response && response.status) ? response.status : "?";
        var unwrapped = unwrapPage(data);
        var decoded = unwrapped !== data;
        var mb = parseTrafficFromPage(unwrapped);
        callback({ mb: mb, debug: mb == null ? buildDebugInfo(status, unwrapped, decoded) : null });
      });
    }

    // 流量读不到时的诊断信息：状态码、页面长度、是否解过 Base64、
    // “流量”出现在哪里（正文/代码里/没有）、附近的页面片段，帮助定位页面结构
    function buildDebugInfo(status, html, decoded) {
      var raw = String(html);
      var text = raw.replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/\s+/g, " ")
        .replace(/^\s+|\s+$/g, "");
      var idx = text.indexOf("流量");
      var where, snippet;
      if (idx !== -1) {
        where = "正文";
        snippet = text.substring(Math.max(0, idx - 120), idx + 180);
      } else {
        var ridx = raw.indexOf("流量");
        if (ridx !== -1) {
          where = "代码";
          snippet = raw.substring(Math.max(0, ridx - 120), ridx + 180).replace(/\s+/g, " ");
        } else {
          where = "无";
          snippet = text.substring(0, 200) || raw.substring(0, 200).replace(/\s+/g, " ");
        }
      }
      var info = "调试 v" + VERSION + " 状态" + status + " 长度" + raw.length
        + " 解码" + (decoded ? "是" : "否") + " 含流量" + where + " 片段：" + snippet;
      return info.substring(0, 600);
    }

    // 签到完成后，根据开关决定通知内容
    function finishCheckin(result, msg) {
      var isSuccess = result && result.ret === 1;
      var alreadyDone = !isSuccess && msg && (msg.indexOf("已经") !== -1 || msg.indexOf("重复") !== -1);

      function notify(remainingMB, debug) {
        if (isSuccess || alreadyDone) {
          if (!opts.notify_result) { $done(); return; }
          var title = alreadyDone ? "ikuuu 签到" : "ikuuu 签到成功";
          var subtitle = alreadyDone ? "今日已签到" : "";
          var content = msg;
          if (opts.notify_traffic) {
            if (remainingMB != null) content += "\n剩余流量：" + formatMB(remainingMB);
            else content += "\n剩余流量：读取失败" + (debug ? "\n" + debug : "");
          }
          $notification.post(title, subtitle, content);
        } else {
          // 失败始终通知一次，不然插件坏了都不知道
          $notification.post("ikuuu 签到", "签到未成功", msg + "（Cookie 可能过期了，请打开手动抓取 Cookie 开关重新抓取一次）");
        }
        $done();
      }

      // 不通知流量就不多请求页面；否则签到后直接读页面拿最新剩余流量
      if (!opts.notify_traffic) { notify(null, null); return; }
      fetchTraffic(function (res) { notify(res.mb, res.debug); });
    }

    // 签到请求：跟随 Loon 规则走，不强制直连（电信 5G 直连 ikuuu.top 会超时）。
    // 早上 8:00 手机刚被定时任务唤醒时网络
    // 经常还没准备好，单次请求容易超时/被拒绝，所以失败后间隔重试，
    // 最多试 5 次；手动运行时网络是通的，通常第一次就成功，不受影响。
    // 2026-12-16: 节点那条路出现 SSL 握手失败、重试同一条路没用，
    // 改为两条路轮流试：选中的路 -> 另一条路 -> 选中的路 -> 另一条路 -> 选中的路
    var altRoute = opts.node === "DIRECT" ? "节点选择" : "DIRECT";
    function routeFor(attempt) { return attempt % 2 === 1 ? opts.node : altRoute; }
    function postCheckin(attempt) {
      attempt = attempt || 1;
      usedRoute = routeFor(attempt);
      var postOpts = {
        url: CHECKIN_URL,
        headers: {
          "Cookie": savedCookie,
          "Accept": "application/json, text/javascript, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          "User-Agent": UA,
          "Referer": USER_URL,
          "Origin": "https://ikuuu.top"
        },
        body: "",
        node: usedRoute,
        timeout: 20000
      };
      $httpClient.post(postOpts, function (error, response, data) {
        if (error) {
          if (attempt < 5) {
            var delay = [3, 5, 10, 15][attempt - 1] * 1000;
            setTimeout(function () { postCheckin(attempt + 1); }, delay);
            return;
          }
          $notification.post("ikuuu 签到", "签到失败", "两条路轮流重试 5 次仍网络请求出错：" + error);
          $done();
          return;
        }
        try {
          var result = JSON.parse(data);
          var msg = result.msg || "签到完成";
          finishCheckin(result, msg);
        } catch (e) {
          $notification.post("ikuuu 签到", "签到失败", "服务器返回异常，Cookie 可能已过期，请打开手动抓取 Cookie 开关重新抓取一次。");
          $done();
        }
      });
    }
    postCheckin();
  }
}
