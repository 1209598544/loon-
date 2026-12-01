// ikuuu 每日自动签到脚本（Loon 用）
// 两种运行模式共用一个文件：
//  1. http-request 模式：打开 ikuuu.org 的用户中心时，自动抓取登录 Cookie 保存到本地
//  2. cron 模式：每天定时用保存的 Cookie 请求签到接口，并按插件开关通知结果和剩余流量
// 签到接口：POST https://ikuuu.org/user/checkin（SSPanel 通用接口）
// 剩余流量：从用户中心页面 https://ikuuu.org/user 读取
//
// 插件开关（插件 [Argument] 里设置，脚本通过 $argument 收到，都是 true/false）：
//  notify_result  是否通知签到结果（默认开）
//  notify_traffic 是否在通知里附带剩余流量（默认开）
//  read_before    先读流量再签到（默认开）：签到前读页面剩余流量，再用「页面读数 + 本次赠送」
//                 算出签到后剩余流量；关掉则签到后直接读页面拿最新剩余流量

var COOKIE_KEY = "ikuuu_cookie";
var CHECKIN_URL = "https://ikuuu.org/user/checkin";
var USER_URL = "https://ikuuu.org/user";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 开关解析 ----------
function getOptions() {
  var opts = { notify_result: true, notify_traffic: true, read_before: true };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      // 插件参数列表：{notify_result: true, notify_traffic: true, read_before: true}
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.notify_traffic === "boolean") opts.notify_traffic = arg.notify_traffic;
      if (typeof arg.read_before === "boolean") opts.read_before = arg.read_before;
      // 兼容字符串形式的 "true"/"false"
      if (typeof arg.notify_result === "string") opts.notify_result = arg.notify_result !== "false";
      if (typeof arg.notify_traffic === "string") opts.notify_traffic = arg.notify_traffic !== "false";
      if (typeof arg.read_before === "string") opts.read_before = arg.read_before !== "false";
    } else if (typeof arg === "string" && arg) {
      // 兼容字符串参数："notify_result=true&notify_traffic=true&read_before=true" 或 JSON
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.notify_result === "boolean") opts.notify_result = obj.notify_result;
          if (typeof obj.notify_traffic === "boolean") opts.notify_traffic = obj.notify_traffic;
          if (typeof obj.read_before === "boolean") opts.read_before = obj.read_before;
        }
      } catch (e) {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length === 2) {
            var v = kv[1] === "true" || kv[1] === "1";
            if (kv[0] === "notify_result") opts.notify_result = v;
            if (kv[0] === "notify_traffic") opts.notify_traffic = v;
            if (kv[0] === "read_before") opts.read_before = v;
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

// 从签到返回的 msg 里找本次赠送的流量，如“获得了 250 MB 流量”，找不到返回 null
function parseBonusFromMsg(msg) {
  if (!msg) return null;
  var m = msg.match(/获得[^0-9]{0,20}?(\d+(?:\.\d+)?)\s*(TB|GB|MB|KB)/);
  if (m) return toMB(m[1], m[2]);
  m = msg.match(/(\d+(?:\.\d+)?)\s*(TB|GB|MB)/);
  return m ? toMB(m[1], m[2]) : null;
}

// ---------- http-request 模式：抓 Cookie ----------
if (typeof $request !== "undefined" && $request && $request.headers) {
  var headers = $request.headers;
  var cookie = headers["Cookie"] || headers["cookie"] || "";
  if (cookie) {
    $persistentStore.write(cookie, COOKIE_KEY);
    $notification.post("ikuuu 签到", "Cookie 获取成功", "已保存登录状态，每天 8:00 自动签到。");
  }
  $done({});
} else {
  // ---------- cron 模式：签到 ----------
  var opts = getOptions();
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

    // 读一次用户中心页面，返回剩余流量（MB），失败返回 null
    function fetchTraffic(callback) {
      $httpClient.get({ url: USER_URL, headers: baseHeaders }, function (error, response, data) {
        if (error || !data) { callback(null); return; }
        callback(parseTrafficFromPage(data));
      });
    }

    // 签到完成后，根据开关决定通知内容
    // beforeMB：签到前读到的剩余流量（read_before 开时才有）
    function finishCheckin(result, msg, beforeMB) {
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

      // 不通知流量就不多请求页面
      if (!opts.notify_traffic) { notify(null); return; }

      // 先读流量模式：页面读数 + 本次赠送
      if (opts.read_before && beforeMB != null) {
        var bonus = parseBonusFromMsg(msg);
        if (isSuccess && bonus != null) { notify(beforeMB + bonus); return; }
        if (alreadyDone) { notify(beforeMB); return; }
        // 赠送解析不到，签到后再读一次页面
      }
      // 其他情况：签到后直接读页面拿最新剩余流量
      fetchTraffic(function (afterMB) { notify(afterMB); });
    }

    function doCheckin(beforeMB) {
      $httpClient.post({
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
      }, function (error, response, data) {
        if (error) {
          $notification.post("ikuuu 签到", "签到失败", "网络请求出错：" + error);
          $done();
          return;
        }
        try {
          var result = JSON.parse(data);
          var msg = result.msg || "签到完成";
          finishCheckin(result, msg, beforeMB);
        } catch (e) {
          $notification.post("ikuuu 签到", "签到失败", "服务器返回异常，Cookie 可能已过期，请重新登录 ikuuu.org 抓取一次。");
          $done();
        }
      });
    }

    // 先读流量模式：签到前先读一次页面；否则直接签到
    if (opts.read_before && opts.notify_traffic) {
      fetchTraffic(function (mb) { doCheckin(mb); });
    } else {
      doCheckin(null);
    }
  }
}
