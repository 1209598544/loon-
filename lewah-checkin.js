// 乐蛙每日自动签到脚本（Loon 用）
// 两种运行模式共用一个文件：
//  1. http-response 模式：打开乐蛙页面时抓取登录 Cookie，
//     只有插件里的“手动抓取 Cookie”开关打开时才抓，平时关着就什么都不做；
//     开关打开时每次抓取都会通知结果（成功/没登录），方便确认有没有抓到
//  2. cron 模式：每天定时用之前保存的 Cookie 请求签到接口，
//     并按插件开关通知结果、爆米花余额和会员剩余天数
// 签到接口：POST https://fp.taotu.ink/api/auth/sign-in
// 爆米花余额和连签天数：签到接口返回里直接带最新值（popcorn / streak）
// 会员剩余天数：签到后读账号信息 https://fp.taotu.ink/api/auth/me，
//     用 user.membershipExpiry（到期时间）算剩余天数，算法和网页上一致
//
// 插件开关（插件 [Argument] 里设置，脚本通过 $argument 收到）：
//  notify_result     是否通知签到结果（默认开）
//  notify_balance    是否在通知里附带爆米花余额和连签天数（默认开）
//  notify_membership 是否在通知里附带会员剩余天数（默认开）
//  capture_cookie    是否手动抓取 Cookie（默认关，需要时打开，抓到后关掉）
// 签到固定走 DIRECT 直连，不再提供节点选择。

var COOKIE_KEY = "lewah_cookie";
var NOTIFY_AT_KEY = "lewah_capture_notify_at";
var SIGNIN_URL = "https://fp.taotu.ink/api/auth/sign-in";
var ME_URL = "https://fp.taotu.ink/api/auth/me";
var HOME_URL = "https://fp.taotu.ink/home";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 开关解析 ----------
function getOptions() {
  var opts = { notify_result: true, notify_balance: true, notify_membership: true, capture_cookie: false };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      // 插件参数列表：{notify_result: true, notify_balance: true, notify_membership: true, capture_cookie: false}
      if (typeof arg.notify_result === "boolean") opts.notify_result = arg.notify_result;
      if (typeof arg.notify_balance === "boolean") opts.notify_balance = arg.notify_balance;
      if (typeof arg.notify_membership === "boolean") opts.notify_membership = arg.notify_membership;
      if (typeof arg.capture_cookie === "boolean") opts.capture_cookie = arg.capture_cookie;
      // 兼容字符串形式的 "true"/"false"
      if (typeof arg.notify_result === "string") opts.notify_result = arg.notify_result !== "false";
      if (typeof arg.notify_balance === "string") opts.notify_balance = arg.notify_balance !== "false";
      if (typeof arg.notify_membership === "string") opts.notify_membership = arg.notify_membership !== "false";
      if (typeof arg.capture_cookie === "string") opts.capture_cookie = arg.capture_cookie !== "false";
    } else if (typeof arg === "string" && arg) {
      // 兼容字符串参数："notify_result=true&notify_balance=true&notify_membership=true&capture_cookie=false" 或 JSON
      try {
        var obj = JSON.parse(arg);
        if (obj && typeof obj === "object") {
          if (typeof obj.notify_result === "boolean") opts.notify_result = obj.notify_result;
          if (typeof obj.notify_balance === "boolean") opts.notify_balance = obj.notify_balance;
          if (typeof obj.notify_membership === "boolean") opts.notify_membership = obj.notify_membership;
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
            if (kv[0] === "notify_membership") opts.notify_membership = v;
            if (kv[0] === "capture_cookie") opts.capture_cookie = v;
          }
        }
      }
    }
  } catch (e) {}
  return opts;
}

// 抓 Cookie 的通知去重：打开一次页面可能触发多次，10 秒内只通知一次
function shouldNotifyCapture() {
  var now = Date.now();
  var last = parseInt($persistentStore.read(NOTIFY_AT_KEY) || "0", 10);
  if (now - last < 10000) return false;
  $persistentStore.write(String(now), NOTIFY_AT_KEY);
  return true;
}

// ---------- http-response 模式：手动抓 Cookie ----------
// 只有“手动抓取 Cookie”开关打开时才抓，平时关着就什么都不做，直接放行。
// 插件把本脚本挂在 /api/auth/me 的响应上：登录状态有效（HTTP 200）才保存 Cookie，
// 避免把过期或未登录的 Cookie 存下来覆盖掉好的；没登录时也会通知说明，
// 不会悄无声息没反应。
var opts = getOptions();
if (typeof $request !== "undefined" && $request && $request.headers) {
  if (opts.capture_cookie) {
    var status = (typeof $response !== "undefined" && $response && $response.status) ? $response.status : 0;
    var cookie = $request.headers["Cookie"] || $request.headers["cookie"] || "";
    if (cookie && cookie.indexOf("=") > 0 && status === 200) {
      $persistentStore.write(cookie, COOKIE_KEY);
      if (shouldNotifyCapture()) {
        $notification.post("乐蛙签到", "Cookie 获取成功", "已保存登录状态，每天 8:05 自动签到领爆米花，记得把手动抓取 Cookie 开关关掉。");
      }
    } else if (shouldNotifyCapture()) {
      $notification.post("乐蛙签到", "Cookie 抓取失败", "状态码 " + status + "，Cookie " + (cookie ? "有" : "无") + "，路径 " + ($request.url || ""));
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
    var baseHeaders = {
      "Cookie": savedCookie,
      "User-Agent": UA,
      "Accept": "application/json",
      "Referer": HOME_URL
    };

    // 读一次账号信息，返回会员剩余天数那一行文字，读不到返回 null；固定走 DIRECT
    function fetchMembership(callback) {
      // timeout 单位是毫秒：不写默认只有 5000（5 秒），站点响应慢就会误报失败
      var reqOpts = { url: ME_URL, headers: baseHeaders, node: "DIRECT", timeout: 20000 };
      $httpClient.get(reqOpts, function (error, response, data) {
        if (error || !data) { callback(null); return; }
        try {
          var user = JSON.parse(data).user;
          if (!user) { callback(null); return; }
          if (!user.membershipExpiry) {
            callback(user.isWhitelist ? "会员：白名单，无到期时间" : null);
            return;
          }
          var expiry = new Date(user.membershipExpiry);
          if (isNaN(expiry.getTime())) { callback(null); return; }
          // 剩余天数算法和网页上一致：向上取整，最小 0
          var days = Math.max(0, Math.ceil((expiry.getTime() - Date.now()) / 86400000));
          var tier = user.membershipTier === "yearly" ? "年卡"
            : user.membershipTier === "quarterly" ? "季卡"
            : user.membershipTier === "monthly" ? "月卡" : "";
          var dateText = expiry.getFullYear() + "-" +
            ("0" + (expiry.getMonth() + 1)).slice(-2) + "-" +
            ("0" + expiry.getDate()).slice(-2);
          if (days > 0) {
            callback("会员剩余：" + days + " 天（" + (tier ? tier + "，" : "") + "到期 " + dateText + "）");
          } else {
            callback("会员已过期（到期 " + dateText + "）");
          }
        } catch (e) {
          callback(null);
        }
      });
    }

    // 签到完成后，根据开关决定通知内容
    function finishCheckin(result, msg) {
      var isSuccess = !!(result && result.success);
      var alreadyDone = !isSuccess && msg && msg.indexOf("已签到") !== -1;

      if (!(isSuccess || alreadyDone)) {
        // 失败始终通知一次，不然插件坏了都不知道
        if (result && result.disabled) {
          $notification.post("乐蛙签到", "签到未成功", msg || "签到功能已被管理员关闭。");
        } else {
          $notification.post("乐蛙签到", "签到未成功", msg + "（Cookie 可能过期了，请打开手动抓取 Cookie 开关重新抓取一次）");
        }
        $done();
        return;
      }

      if (!opts.notify_result) { $done(); return; }

      function notify(membershipLine) {
        var title = alreadyDone ? "乐蛙签到" : "乐蛙签到成功";
        var subtitle = alreadyDone ? "今日已签到" : "";
        var content = msg;
        if (opts.notify_balance) {
          if (typeof result.popcorn === "number") content += "\n爆米花余额：" + result.popcorn;
          else content += "\n爆米花余额：读取失败";
          if (typeof result.streak === "number") content += "\n已连签 " + result.streak + " 天";
        }
        if (opts.notify_membership) {
          content += "\n" + (membershipLine || "会员剩余天数：读取失败");
        }
        $notification.post(title, subtitle, content);
        $done();
      }

      // 不通知会员天数就不多请求账号信息；否则签到后直接读最新到期时间
      if (!opts.notify_membership) { notify(null); return; }
      fetchMembership(notify);
    }

    // 签到请求：固定走 DIRECT。早上 8:05 手机刚被定时任务唤醒时网络
    // 经常还没准备好，单次请求容易超时，所以网络失败后间隔重试，
    // 最多试 5 次；timeout 单位是毫秒，写 20000 = 20 秒（不写默认只有 5 秒）。
    function postCheckin(attempt) {
      attempt = attempt || 1;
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
        node: "DIRECT",
        timeout: 20000
      };
      $httpClient.post(postOpts, function (error, response, data) {
        if (error) {
          if (attempt < 5) {
            var delay = [5, 10, 20, 30][attempt - 1] * 1000;
            setTimeout(function () { postCheckin(attempt + 1); }, delay);
            return;
          }
          $notification.post("乐蛙签到", "签到失败", "重试 5 次仍网络请求出错：" + error);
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
