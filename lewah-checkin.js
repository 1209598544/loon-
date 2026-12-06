// 乐蛙每日自动签到脚本（Loon 用）
// 站点：https://fp.taotu.ink （乐蛙私人影库）
// 两种运行模式共用一个文件：
//  1. http-response 模式：打开乐蛙页面、登录状态确认有效时，自动抓取 Cookie 保存到本地
//  2. cron 模式：每天定时用保存的 Cookie 调用签到接口领爆米花，并通知结果
// 签到接口：POST https://fp.taotu.ink/api/auth/sign-in
// 返回 JSON：{ success, message, popcorn（爆米花余额）, balance, streak（连签天数） }
//
// 插件开关（插件 [Argument] 里设置，脚本通过 $argument 收到）：
//  notify_result  是否通知签到结果（默认开）
//  notify_cookie  抓到 Cookie 后是否通知（默认开，只在 Cookie 变化时通知）
//  node  指定节点（下拉选：“节点选择”=走节点选择策略组；DIRECT=直连）

var COOKIE_KEY = "lewah_cookie";
var SIGNIN_URL = "https://fp.taotu.ink/api/auth/sign-in";
var HOME_URL = "https://fp.taotu.ink/home";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

// ---------- 开关解析 ----------
function normalizeNode(value) {
  var v = String(value == null ? "" : value).replace(/^\s+|\s+$/g, "");
  if (v === "" || v === "跟随分流" || v === "默认" || v === "自动") return "";
  return v;
}

function toBool(value, fallback) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value !== "false" && value !== "0";
  return fallback;
}

function readOptions() {
  var opts = { notify_result: true, notify_cookie: true, node: "" };
  try {
    var arg = (typeof $argument !== "undefined") ? $argument : null;
    if (arg && typeof arg === "object") {
      opts.notify_result = toBool(arg.notify_result, opts.notify_result);
      opts.notify_cookie = toBool(arg.notify_cookie, opts.notify_cookie);
      if (typeof arg.node === "string") opts.node = normalizeNode(arg.node);
    } else if (typeof arg === "string" && arg) {
      var obj = null;
      try { obj = JSON.parse(arg); } catch (e) {}
      if (obj && typeof obj === "object") {
        opts.notify_result = toBool(obj.notify_result, opts.notify_result);
        opts.notify_cookie = toBool(obj.notify_cookie, opts.notify_cookie);
        if (typeof obj.node === "string") opts.node = normalizeNode(obj.node);
      } else {
        var parts = arg.split("&");
        for (var i = 0; i < parts.length; i++) {
          var kv = parts[i].split("=");
          if (kv.length !== 2) continue;
          if (kv[0] === "notify_result") opts.notify_result = toBool(kv[1], opts.notify_result);
          if (kv[0] === "notify_cookie") opts.notify_cookie = toBool(kv[1], opts.notify_cookie);
          if (kv[0] === "node") opts.node = normalizeNode(kv[1]);
        }
      }
    }
  } catch (e) {}
  return opts;
}

var opts = readOptions();

// ---------- 抓 Cookie 模式 ----------
// 插件把本脚本挂在 /api/auth/me 的响应上：只有登录状态有效（HTTP 200）时才保存 Cookie，
// 避免把过期或未登录的 Cookie 存下来覆盖掉好的。
if (typeof $request !== "undefined" && $request && $request.headers) {
  var status = (typeof $response !== "undefined" && $response && $response.status) ? $response.status : 0;
  var cookie = $request.headers["Cookie"] || $request.headers["cookie"] || "";
  if (cookie && status === 200) {
    var old = $persistentStore.read(COOKIE_KEY);
    if (cookie !== old) {
      $persistentStore.write(cookie, COOKIE_KEY);
      if (opts.notify_cookie) {
        $notification.post("乐蛙签到", "Cookie 获取成功", "已保存登录状态，每天 8:05 自动签到领爆米花。");
      }
    }
  }
  $done({});
} else {
  // ---------- cron 模式：签到 ----------
  var savedCookie = $persistentStore.read(COOKIE_KEY);

  if (!savedCookie) {
    $notification.post("乐蛙签到", "签到失败", "没有找到登录 Cookie，请先用浏览器打开 fp.taotu.ink 登录一次。");
    $done();
  } else {
    var req = {
      url: SIGNIN_URL,
      headers: {
        "Cookie": savedCookie,
        "User-Agent": UA,
        "Accept": "application/json",
        "Referer": HOME_URL,
        "Origin": "https://fp.taotu.ink"
      },
      body: ""
    };
    if (opts.node) req.node = opts.node;

    $httpClient.post(req, function (error, response, data) {
      if (error) {
        $notification.post("乐蛙签到", "签到失败", "网络请求出错：" + error);
        $done();
        return;
      }

      var httpStatus = (response && response.status) ? response.status : 0;
      var result = null;
      try { result = JSON.parse(data); } catch (e) {}

      if (!result) {
        $notification.post("乐蛙签到", "签到失败", "服务器返回异常（HTTP " + httpStatus + "），Cookie 可能已过期，请重新登录 fp.taotu.ink 抓取一次。");
        $done();
        return;
      }

      var msg = result.message || "";
      var extra = "";
      if (typeof result.popcorn === "number") extra += "\n爆米花余额：" + result.popcorn;
      if (typeof result.streak === "number") extra += "\n已连签 " + result.streak + " 天";

      if (result.success) {
        if (opts.notify_result) {
          $notification.post("乐蛙签到成功", "", (msg || "签到成功") + extra);
        }
      } else if (msg.indexOf("已签到") !== -1) {
        if (opts.notify_result) {
          $notification.post("乐蛙签到", "今日已签到", msg + extra);
        }
      } else if (result.disabled) {
        // 失败类始终通知，不然插件坏了都不知道
        $notification.post("乐蛙签到", "签到未成功", msg || "签到功能已被管理员关闭。");
      } else {
        $notification.post("乐蛙签到", "签到未成功", (msg || "未知错误") + "（Cookie 可能过期了，请重新登录 fp.taotu.ink 抓取一次）");
      }
      $done();
    });
  }
}
