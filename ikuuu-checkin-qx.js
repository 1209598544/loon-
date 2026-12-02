// ikuuu 每日自动签到脚本（Quantumult X 用）
// 与 Loon 版 ikuuu-checkin.js 同源，API 已做双端兼容：
//  $persistentStore（Loon）/ $prefs（QX）自动切换，
//  $notification.post（Loon）/ $notify（QX）自动切换。
// 两种运行模式共用一个文件：
//  1. script-request-header 模式：QX 里打开 ikuuu.org 的用户中心时抓取登录 Cookie。
//     QX 没有插件开关，抓取开关就是 QX 里这条重写规则本身的启用状态：
//     需要抓 Cookie 时在 QX 重写里启用这条规则，打开一次 ikuuu.org，
//     看到“Cookie 获取成功”后把这条规则关掉，平时关着就什么都不做。
//  2. cron 模式：每天定时用之前保存的 Cookie 请求签到接口，
//     并通知结果和剩余流量。
// 签到接口：POST https://ikuuu.org/user/checkin（SSPanel 通用接口）
// 剩余流量：签到后从用户中心页面 https://ikuuu.org/user 直接读取最新值
// QX 里 $httpClient 的请求默认直连，不走代理，和 Loon 版固定 DIRECT 一致。
//
// QX 配置里的用法：
//  [rewrite_local]
//  ^https://ikuuu.org/user url script-request-header https://raw.githubusercontent.com/1209598544/loon-/main/ikuuu-checkin-qx.js, tag=ikuuu Cookie 获取, enabled=false
//  [task_local]
//  0 8 * * * https://raw.githubusercontent.com/1209598544/loon-/main/ikuuu-checkin-qx.js, tag=ikuuu 每日签到, enabled=true

var COOKIE_KEY = "ikuuu_cookie";
var CHECKIN_URL = "https://ikuuu.org/user/checkin";
var USER_URL = "https://ikuuu.org/user";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 双端兼容：存储 ----------
var store = {
  read: function (k) {
    try { if (typeof $persistentStore !== "undefined" && $persistentStore) return $persistentStore.read(k); } catch (e) {}
    try { if (typeof $prefs !== "undefined" && $prefs) return $prefs.valueForKey(k); } catch (e) {}
    return null;
  },
  write: function (v, k) {
    try { if (typeof $persistentStore !== "undefined" && $persistentStore) return $persistentStore.write(v, k); } catch (e) {}
    try { if (typeof $prefs !== "undefined" && $prefs) return $prefs.setValueForKey(v, k); } catch (e) {}
  }
};

// ---------- 双端兼容：通知 ----------
function notify(title, subtitle, body) {
  try { if (typeof $notify !== "undefined" && $notify) { $notify(title, subtitle, body); return; } } catch (e) {}
  try { if (typeof $notification !== "undefined" && $notification) $notification.post(title, subtitle, body); } catch (e) {}
}

// ---------- 开关解析 ----------
// QX 的 cron 任务不传 $argument 时默认全部通知都开；
// 如果环境提供了 $argument（例如 "notify_result=true&notify_traffic=false"），按它来。
function getOptions() {
  var opts = { notify_result: true, notify_traffic: true };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.notify_traffic === "boolean") opts.notify_traffic = arg.notify_traffic;
      if (typeof arg.notify_result === "string") opts.notify_result = arg.notify_result !== "false";
      if (typeof arg.notify_traffic === "string") opts.notify_traffic = arg.notify_traffic !== "false";
    } else if (typeof arg === "string" && arg) {
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.notify_result === "boolean") opts.notify_result = obj.notify_result;
          if (typeof obj.notify_traffic === "boolean") opts.notify_traffic = obj.notify_traffic;
        }
      } catch (e) {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length === 2) {
            var v = kv[1] === "true" || kv[1] === "1";
            if (kv[0] === "notify_result") opts.notify_result = v;
            if (kv[0] === "notify_traffic") opts.notify_traffic = v;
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

// ---------- script-request-header 模式：抓 Cookie ----------
// QX 里这条重写规则本身就是开关：启用规则时打开 ikuuu.org 就抓，平时规则关着就不抓
var opts = getOptions();
if (typeof $request !== "undefined" && $request && $request.headers) {
  var headers = $request.headers;
  var cookie = headers["Cookie"] || headers["cookie"] || "";
  if (cookie) {
    store.write(cookie, COOKIE_KEY);
    notify("ikuuu 签到", "Cookie 获取成功", "已保存登录状态，每天 8:00 自动签到，记得把 QX 里这条 ikuuu Cookie 获取规则关掉。");
  }
  $done({});
} else {
  // ---------- cron 模式：签到，直接用之前保存的 Cookie ----------
  var savedCookie = store.read(COOKIE_KEY);

  if (!savedCookie) {
    notify("ikuuu 签到", "签到失败", "没有找到登录 Cookie，请先启用 QX 里 ikuuu Cookie 获取那条重写规则，再打开一次 ikuuu.org 抓取。");
    $done();
  } else {
    var baseHeaders = {
      "Cookie": savedCookie,
      "User-Agent": UA,
      "Referer": USER_URL,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
    };

    // 读一次用户中心页面，返回剩余流量（MB），失败返回 null
    function fetchTraffic(callback) {
      var reqOpts = { url: USER_URL, headers: baseHeaders };
      $httpClient.get(reqOpts, function (error, response, data) {
        if (error || !data) { callback(null); return; }
        callback(parseTrafficFromPage(data));
      });
    }

    // 签到完成后，根据开关决定通知内容
    function finishCheckin(result, msg) {
      var isSuccess = result && result.ret === 1;
      var alreadyDone = !isSuccess && msg && (msg.indexOf("已经") !== -1 || msg.indexOf("重复") !== -1);

      function notify2(remainingMB) {
        if (isSuccess || alreadyDone) {
          if (!opts.notify_result) { $done(); return; }
          var title = alreadyDone ? "ikuuu 签到" : "ikuuu 签到成功";
          var subtitle = alreadyDone ? "今日已签到" : "";
          var content = msg;
          if (opts.notify_traffic) {
            if (remainingMB != null) content += "\n剩余流量：" + formatMB(remainingMB);
            else content += "\n剩余流量：读取失败";
          }
          notify(title, subtitle, content);
        } else {
          // 失败始终通知一次，不然插件坏了都不知道
          notify("ikuuu 签到", "签到未成功", msg + "（Cookie 可能过期了，请重新抓取一次）");
        }
        $done();
      }

      // 不通知流量就不多请求页面；否则签到后直接读页面拿最新剩余流量
      if (!opts.notify_traffic) { notify2(null); return; }
      fetchTraffic(function (afterMB) { notify2(afterMB); });
    }

    // 签到请求
    function postCheckin() {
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
      $httpClient.post(postOpts, function (error, response, data) {
        if (error) {
          notify("ikuuu 签到", "签到失败", "网络请求出错：" + error);
          $done();
          return;
        }
        try {
          var result = JSON.parse(data);
          var msg = result.msg || "签到完成";
          finishCheckin(result, msg);
        } catch (e) {
          notify("ikuuu 签到", "签到失败", "服务器返回异常，Cookie 可能已过期，请重新抓取一次。");
          $done();
        }
      });
    }
    postCheckin();
  }
}
