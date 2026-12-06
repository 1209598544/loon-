// 乐蛙每日自动签到脚本（Loon 用）
// 两种运行模式共用一个文件：
//  1. http-response 模式：打开乐蛙页面时抓取登录 Cookie，
//     只有插件里的“手动抓取 Cookie”开关打开时才抓，平时关着就什么都不做
//  2. cron 模式：每天定时用之前保存的 Cookie 请求签到接口，
//     并按插件开关通知结果和爆米花余额
// 签到接口：POST https://fp.taotu.ink/api/auth/sign-in
// 爆米花余额和连签天数：签到接口返回里直接带最新值（popcorn / streak）
//
// 插件开关（插件 [Argument] 里设置，脚本通过 $argument 收到）：
//  notify_result  是否通知签到结果（默认开）
//  notify_balance 是否在通知里附带爆米花余额和连签天数（默认开）
//  capture_cookie 是否手动抓取 Cookie（默认关，需要时打开，抓到后关掉）
// 签到固定走 DIRECT 直连，不再提供节点选择。

var COOKIE_KEY = "lewah_cookie";
var SIGNIN_URL = "https://fp.taotu.ink/api/auth/sign-in";
var HOME_URL = "https://fp.taotu.ink/home";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 开关解析 ----------
function getOptions() {
  var opts = { notify_result: true, notify_balance: true, capture_cookie: false };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      // 插件参数列表：{notify_result: true, notify_balance: true, capture_cookie: false}
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.notify_balance === "boolean") opts.notify_balance = arg.notify_balance;
      if (typeof arg.capture_cookie === "boolean") opts.capture_cookie = arg.capture_cookie;
      // 兼容字符串形式的 "true"/"false"
      if (typeof arg.notify_result === "string") opts.notify_result = arg.notify_result !== "false";
      if (typeof arg.notify_balance === "string") opts.notify_balance = arg.notify_balance !== "false";
      if (typeof arg.capture_cookie === "string") opts.capture_cookie = arg.capture_cookie !== "false";
    } else if (typeof arg === "string" && arg) {
      // 兼容字符串参数："notify_result=true&notify_balance=true&capture_cookie=false" 或 JSON
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.notify_result === "boolean") opts.notify_result = obj.notify_result;
          if (typeof obj.notify_balance === "boolean") opts.notify_balance = obj.notify_balance;
          if (typeof obj.capture_cookie === "boolean") opts.capture_cookie = obj.capture_cookie;
        }
      } catch (e) {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length === 2) {
            var v = kv[1] === "true" || kv[1] === "1";
            if (kv[0] === "notify_result") opts.notify_result = v;
            if (kv[0] === "notify_balance") opts.notify_balance = v;
            if (kv[0] === "capture_cookie") opts.capture_cookie = v;
          }
        }
      }
    }
  } catch (e) {}
  return opts;
}

// ---------- http-response 模式：手动抓 Cookie ----------
// 只有“手动抓取 Cookie”开关打开时才抓，平时关着就什么都不做，直接放行。
// 插件把本脚本挂在 /api/auth/me 的响应上：只有登录状态有效（HTTP 200）时才保存，
// 避免把过期或未登录的 Cookie 存下来覆盖掉好的；Cookie 没变化时不重复通知。
var opts = getOptions();
if (typeof $request !== "undefined" && $request && $request.headers) {
  if (opts.capture_cookie) {
    var status = (typeof $response !== "undefined" && $response && $response.status) ? $response.status : 0;
    var cookie = $request.headers["Cookie"] || $request.headers["cookie"] || "";
    if (cookie && status === 200) {
      var old = $persistentStore.read(COOKIE_KEY);
      if (cookie !== old) {
        $persistentStore.write(cookie, COOKIE_KEY);
        $notification.post("乐蛙签到", "Cookie 获取成功", "已保存登录状态，每天 8:05 自动签到领爆米花，记得把手动抓取 Cookie 开关关掉。");
      }
    }
  }
  $done({});
} else {
  // ---------- cron 模式：签到，直接用之前保存的 Cookie ----------
  var savedCookie = $persistentStore.read(COOKIE_KEY);

  if (!savedCookie) {
    $notification.post("乐蛙签到", "签到失败", "没有找到登录 Cookie，请打开插件里的手动抓取 Cookie 开关，再打开一次 fp.taotu.ink 抓取。");
    $done();
  } else {
    // 签到完成后，根据开关决定通知内容
    function finishCheckin(result, msg) {
      var isSuccess = !!(result && result.success);
      var alreadyDone = !isSuccess && msg && msg.indexOf("已签到") !== -1;

      if (isSuccess || alreadyDone) {
        if (!opts.notify_result) { $done(); return; }
        var title = alreadyDone ? "乐蛙签到" : "乐蛙签到成功";
        var subtitle = alreadyDone ? "今日已签到" : "";
        var content = msg;
        if (opts.notify_balance) {
          if (typeof result.popcorn === "number") content += "\n爆米花余额：" + result.popcorn;
          else content += "\n爆米花余额：读取失败";
          if (typeof result.streak === "number") content += "\n已连签 " + result.streak + " 天";
        }
        $notification.post(title, subtitle, content);
      } else if (result && result.disabled) {
        // 失败始终通知一次，不然插件坏了都不知道
        $notification.post("乐蛙签到", "签到未成功", msg || "签到功能已被管理员关闭。");
      } else {
        $notification.post("乐蛙签到", "签到未成功", msg + "（Cookie 可能过期了，请打开手动抓取 Cookie 开关重新抓取一次）");
      }
      $done();
    }

    // 签到请求：固定走 DIRECT
    function postCheckin() {
      var postOpts = {
        url: SIGNIN_URL,
        headers: {
          "Cookie": savedCookie,
          "Accept": "application/json",
          "User-Agent": UA,
          "Referer": HOME_URL,
          "Origin": "https://fp.taotu.ink"
        },
        body: "",
        node: "DIRECT"
      };
      $httpClient.post(postOpts, function (error, response, data) {
        if (error) {
          $notification.post("乐蛙签到", "签到失败", "网络请求出错：" + error);
          $done();
          return;
        }
        try {
          var result = JSON.parse(data);
          var msg = result.message || (result.success ? "签到成功" : "签到完成");
          finishCheckin(result, msg);
        } catch (e) {
          $notification.post("乐蛙签到", "签到失败", "服务器返回异常，Cookie 可能已过期，请打开手动抓取 Cookie 开关重新抓取一次。");
          $done();
        }
      });
    }
    postCheckin();
  }
}
