// ikuuu 每日自动签到脚本（Loon 用）
// 两种运行模式共用一个文件：
//  1. http-request 模式：打开 ikuuu.org 的用户中心时，自动抓取登录 Cookie 保存到本地
//  2. cron 模式：每天定时用保存的 Cookie 请求签到接口，并按插件开关通知结果和剩余流量
// 签到接口：POST https://ikuuu.org/user/checkin（SSPanel 通用接口）
// 剩余流量：签到后从用户中心页面 https://ikuuu.org/user 直接读取最新值
//
// 插件开关（插件 [Argument] 里设置，脚本通过 $argument 收到）：
//  notify_result  是否通知签到结果（默认开）
//  notify_traffic 是否在通知里附带剩余流量（默认开）
//  notify_cookie  抓到 Cookie 后是否通知（默认开，关掉就静默保存）
//  node  手动指定节点（下拉选：“节点选择”=走节点选择策略组；DIRECT=直连）
// 兜底：如果指定节点请求失败（比如 SSL 握手失败），自动改走 DIRECT 重试一次，
// 这样就算 Loon 里还保存着旧的“节点选择”，签到也不会再因为节点问题失败。

var COOKIE_KEY = "ikuuu_cookie";
var CHECKIN_URL = "https://ikuuu.org/user/checkin";
var USER_URL = "https://ikuuu.org/user";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 开关解析 ----------
// 下拉框的“跟随分流”表示不指定节点，按当前分流走；其他值原样传给 $httpClient 的 node 参数
function normalizeNode(value) {
  var v = String(value == null ? "" : value).replace(/^\s+|\s+$/g, "");
  if (v === "" || v === "跟随分流" || v === "默认" || v === "自动") return "";
  return v;
}

function getOptions() {
  var opts = { notify_result: true, notify_traffic: true, notify_cookie: true, node: "" };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      // 插件参数列表：{notify_result: true, notify_traffic: true, notify_cookie: true, node: ""}
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.notify_traffic === "boolean") opts.notify_traffic = arg.notify_traffic;
      if (typeof arg.notify_cookie === "boolean") opts.notify_cookie = arg.notify_cookie;
      // 兼容字符串形式的 "true"/"false"
      if (typeof arg.notify_result === "string") opts.notify_result = arg.notify_result !== "false";
      if (typeof arg.notify_traffic === "string") opts.notify_traffic = arg.notify_traffic !== "false";
      if (typeof arg.notify_cookie === "string") opts.notify_cookie = arg.notify_cookie !== "false";
      if (typeof arg.node === "string") opts.node = normalizeNode(arg.node);
    } else if (typeof arg === "string" && arg) {
      // 兼容字符串参数："notify_result=true&notify_traffic=true&notify_cookie=true&node=" 或 JSON
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.notify_result === "boolean") opts.notify_result = obj.notify_result;
          if (typeof obj.notify_traffic === "boolean") opts.notify_traffic = obj.notify_traffic;
          if (typeof obj.notify_cookie === "boolean") opts.notify_cookie = obj.notify_cookie;
          if (typeof obj.node === "string") opts.node = normalizeNode(obj.node);
        }
      } catch (e) {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length === 2) {
            var v = kv[1] === "true" || kv[1] === "1";
            if (kv[0] === "notify_result") opts.notify_result = v;
            if (kv[0] === "notify_traffic") opts.notify_traffic = v;
            if (kv[0] === "notify_cookie") opts.notify_cookie = v;
            if (kv[0] === "node") opts.node = normalizeNode(kv[1]);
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
  return null;
}

// ---------- http-request 模式：抓 Cookie ----------
// cron 模式共用同一份开关；http-request 只用到 notify_cookie
var opts = getOptions();
if (typeof $request !== "undefined" && $request && $request.headers) {
  var headers = $request.headers;
  var cookie = headers["Cookie"] || headers["cookie"] || "";
  if (cookie) {
    $persistentStore.write(cookie, COOKIE_KEY);
    if (opts.notify_cookie) {
      $notification.post("ikuuu 签到", "Cookie 获取成功", "已保存登录状态，每天 8:00 自动签到。");
    }
  }
  $done({});
} else {
  // ---------- cron 模式：签到 ----------
  var savedCookie = $persistentStore.read(COOKIE_KEY);

  if (!savedCookie) {
    $notification.post("ikuuu 签到", "签到失败", "没有找到登录 Cookie，请先用浏览器打开 ikuuu.org 登录一次。");
    $done();
  } else {
    var baseHeaders = {
      "Cookie": savedCookie,
      "User-Agent": UA,
      "Referer": USER_URL,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    };

    // 当前实际走的节点：签到成功用的那个节点，流量查询也跟着走它
    var effectiveNode = opts.node;

    // 读一次用户中心页面，返回剩余流量（MB），失败返回 null
    function fetchTraffic(callback) {
      var reqOpts = { url: USER_URL, headers: baseHeaders };
      if (effectiveNode) reqOpts.node = effectiveNode;
      $httpClient.get(reqOpts, function (error, response, data) {
        if (error || !data) { callback(null); return; }
        callback(parseTrafficFromPage(data));
      });
    }

    // 签到完成后，根据开关决定通知内容
    function finishCheckin(result, msg) {
      var isSuccess = result && result.ret === 1;
      var alreadyDone = !isSuccess && msg && (msg.indexOf("已经") !== -1 || msg.indexOf("重复") !== -1);

      function notify(remainingMB) {
        if (isSuccess || alreadyDone) {
          if (!opts.notify_result) { $done(); return; }
          var title = alreadyDone ? "ikuuu 签到" : "ikuuu 签到成功";
          var subtitle = alreadyDone ? "今日已签到" : "";
          var content = msg;
          if (opts.notify_traffic) {
            if (remainingMB != null) content += "\n剩余流量：" + formatMB(remainingMB);
            else content += "\n剩余流量：读取失败";
          }
          $notification.post(title, subtitle, content);
        } else {
          // 失败始终通知一次，不然插件坏了都不知道
          $notification.post("ikuuu 签到", "签到未成功", msg + "（Cookie 可能过期了，请重新登录 ikuuu.org 抓取一次）");
        }
        $done();
      }

      // 不通知流量就不多请求页面；否则签到后直接读页面拿最新剩余流量
      if (!opts.notify_traffic) { notify(null); return; }
      fetchTraffic(function (afterMB) { notify(afterMB); });
    }

    // 签到请求：先走指定节点；如果网络请求失败（比如 SSL 握手失败），
    // 且还没试过 DIRECT，就自动改走 DIRECT 重试一次。两次都失败才通知失败。
    function postCheckin(nodeValue, isRetry) {
      var postOpts = {
        url: CHECKIN_URL,
        headers: {
          "Cookie": savedCookie,
          "Accept": "application/json, text/javascript, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          "User-Agent": UA,
          "Referer": USER_URL,
          "Origin": "https://ikuuu.org"
        },
        body: ""
      };
      if (nodeValue) postOpts.node = nodeValue;
      $httpClient.post(postOpts, function (error, response, data) {
        if (error) {
          if (!isRetry && nodeValue && nodeValue !== "DIRECT") {
            postCheckin("DIRECT", true);
            return;
          }
          $notification.post("ikuuu 签到", "签到失败", "网络请求出错：" + error);
          $done();
          return;
        }
        effectiveNode = nodeValue;
        try {
          var result = JSON.parse(data);
          var msg = result.msg || "签到完成";
          finishCheckin(result, msg);
        } catch (e) {
          $notification.post("ikuuu 签到", "签到失败", "服务器返回异常，Cookie 可能已过期，请重新登录 ikuuu.org 抓取一次。");
          $done();
        }
      });
    }
    postCheckin(opts.node, false);
  }
}
