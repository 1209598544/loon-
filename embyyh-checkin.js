// EmbyPulse (embyyh.dijia.de) 每日签到盲盒脚本（Loon 用）
// http-request 模式：手动抓取开关打开时，打开站点页面抓登录 Cookie
// cron 模式：每天定时 POST /api/user/points/checkin 签到，通知积分
var VERSION = "2026-12-29-v1";
var COOKIE_KEY = "embyyh_cookie";
var CHECKIN_URL = "https://embyyh.dijia.de/api/user/points/checkin";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function getOptions() {
  var opts = { notify_result: true, capture_cookie: false, node: "节点选择" };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.capture_cookie === "boolean") opts.capture_cookie = arg.capture_cookie;
      if (typeof arg.node === "string" && arg.node) opts.node = arg.node;
    }
  } catch (e) {}
  return opts;
}

function notify(title, body) {
  try { $notification.post(title, "", body); } catch (e) {}
}

var opts = getOptions();

// ---------- 抓 Cookie 模式 ----------
if (typeof $request !== "undefined" && $request && $request.headers) {
  if (opts.capture_cookie) {
    var cookie = $request.headers["Cookie"] || $request.headers["cookie"] || "";
    if (cookie) {
      var old = "";
      try { old = $persistentStore.read(COOKIE_KEY) || ""; } catch (e) {}
      if (cookie !== old) {
        try { $persistentStore.write(cookie, COOKIE_KEY); } catch (e) {}
        notify("EmbyPulse 签到", "Cookie 已抓取保存，记得把手动抓取开关关掉");
      }
    }
  }
  $done({});
} else {
  // ---------- 定时签到模式 ----------
  var savedCookie = "";
  try { savedCookie = $persistentStore.read(COOKIE_KEY) || ""; } catch (e) {}
  if (!savedCookie) {
    if (opts.notify_result) notify("EmbyPulse 签到失败", "还没抓到 Cookie：打开插件里的手动抓取开关，再打开一次站点登录页");
    $done();
  } else {
    var routes = [opts.node, opts.node === "DIRECT" ? "节点选择" : "DIRECT"];
    var attempt = function (i) {
      $httpClient.post({
        url: CHECKIN_URL,
        node: routes[i],
        headers: { "Cookie": savedCookie, "User-Agent": UA, "Referer": "https://embyyh.dijia.de/?tab=profile" },
        timeout: 30000
      }, function (error, response, data) {
        if (error || !response) {
          if (i + 1 < routes.length) { attempt(i + 1); return; }
          if (opts.notify_result) notify("EmbyPulse 签到失败", "网络请求失败：" + (error || "无响应"));
          $done();
          return;
        }
        var obj = null;
        try { obj = JSON.parse(data); } catch (e) {}
        if (obj && obj.status === "success") {
          if (opts.notify_result) notify("EmbyPulse 签到成功", "获得 " + (obj.reward || 0) + " 积分，余额 " + (obj.balance != null ? obj.balance : "?") + " Pts");
        } else {
          var msg = (obj && obj.message) || ("HTTP " + response.status);
          if (/已签|已经签|already/i.test(msg)) {
            if (opts.notify_result) notify("EmbyPulse 今日已签", msg);
          } else if (response.status === 401 || response.status === 403 || /登录|未登录|login/i.test(msg)) {
            if (opts.notify_result) notify("EmbyPulse 签到失败", "Cookie 可能过期了，打开手动抓取开关重新抓一次（" + msg + "）");
          } else {
            if (opts.notify_result) notify("EmbyPulse 签到失败", msg);
          }
        }
        $done();
      });
    };
    attempt(0);
  }
}
